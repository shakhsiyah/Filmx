import { Platform, Linking } from 'react-native';
import Purchases, {
  CustomerInfo,
  PurchasesOffering,
  PurchasesPackage,
  PurchasesStoreProduct,
  LOG_LEVEL,
  PRODUCT_CATEGORY,
  INTRO_ELIGIBILITY_STATUS,
  PACKAGE_TYPE,
} from 'react-native-purchases';
import { shouldUseMock } from '@/lib/env';

// Referenced by full name so Expo inlines it in release builds.
const VIP_ENTITLEMENT = process.env.EXPO_PUBLIC_REVENUECAT_VIP_ENTITLEMENT || 'vip';

// RevenueCat offering that holds the discounted VIP package(s) shown by the
// "special offer" paywall. The regular plans live in the *current* offering.
export const DISCOUNT_OFFERING_ID = 'discount';

let configured = false;
// Resolves once configure() has run (or we know it never will). Screens can
// open before the auth flow calls configurePurchases, so every store call
// waits on this instead of failing with "not configured".
let resolveReady: (ok: boolean) => void = () => {};
const ready = new Promise<boolean>((r) => { resolveReady = r; });

const apiKeyForPlatform = (): string | undefined =>
  Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  }) || undefined;

/** True when this build can talk to the App Store / Play Store at all. */
export const purchasesAvailable = (): boolean => !shouldUseMock() && !!apiKeyForPlatform();

// --- VIP entitlement (RevenueCat side) --------------------------------------

export type VipState = { active: boolean; expiresAt: string | null };
let lastVip: VipState | null = null;
const vipListeners = new Set<(v: VipState) => void>();

const vipFrom = (info: CustomerInfo): VipState => {
  const ent = info.entitlements.active[VIP_ENTITLEMENT];
  return { active: !!ent, expiresAt: ent?.expirationDate ?? null };
};

const publishVip = (info: CustomerInfo) => {
  lastVip = vipFrom(info);
  for (const cb of vipListeners) cb(lastVip);
};

/** Latest VIP state RevenueCat reported, or null if we haven't heard yet. */
export const getRevenueCatVip = (): VipState | null => lastVip;

/** Called whenever RevenueCat's view of the VIP entitlement changes. */
export const onVipChange = (cb: (v: VipState) => void): (() => void) => {
  vipListeners.add(cb);
  return () => { vipListeners.delete(cb); };
};

/**
 * Initialise RevenueCat with the platform SDK key and link the current user.
 * The app user id is the Supabase user id, so webhook events can be matched to
 * the right account. Safe to call multiple times — later calls re-identify.
 */
export const configurePurchases = async (userId?: string): Promise<void> => {
  const apiKey = apiKeyForPlatform();
  if (shouldUseMock() || !apiKey) {
    resolveReady(false);
    return;
  }

  if (!configured) {
    if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.DEBUG);
    Purchases.configure({ apiKey, appUserID: userId });
    configured = true;
    Purchases.addCustomerInfoUpdateListener(publishVip);
    resolveReady(true);
  } else if (userId) {
    try { await Purchases.logIn(userId); } catch { /* no-op */ }
  }

  try { publishVip(await Purchases.getCustomerInfo()); } catch { /* offline */ }
};

const whenReady = async (): Promise<boolean> => {
  if (!purchasesAvailable()) return false;
  if (configured) return true;
  // Configure runs after sign-in; don't hang a paywall forever if it never does.
  return Promise.race([ready, new Promise<boolean>((r) => setTimeout(() => r(false), 8000))]);
};

export const isUserCancelled = (e: unknown): boolean =>
  !!(e as { userCancelled?: boolean } | null)?.userCancelled;

// --- Coins (consumables) ------------------------------------------------------

/**
 * Store products for the given coin pack SKUs. The SKUs come from the Payload
 * coin-packages catalog and must match the product ids in App Store Connect /
 * Google Play. Returns a map of sku → product; packs the store doesn't know
 * are simply missing.
 */
export const getCoinProducts = async (skus: string[]): Promise<Record<string, PurchasesStoreProduct>> => {
  if (skus.length === 0 || !(await whenReady())) return {};
  try {
    const products = await Purchases.getProducts(skus, PRODUCT_CATEGORY.NON_SUBSCRIPTION);
    return Object.fromEntries(products.map((p) => [p.identifier, p]));
  } catch (e) {
    if (__DEV__) console.warn('getCoinProducts failed', e);
    return {};
  }
};

/** Buys a coin pack. Coins are credited server-side by the RevenueCat webhook. */
export const purchaseCoinProduct = async (product: PurchasesStoreProduct): Promise<void> => {
  await Purchases.purchaseStoreProduct(product);
};

// --- VIP subscriptions ----------------------------------------------------------

export type VipPackage = {
  pkg: PurchasesPackage;
  cadence: 'weekly' | 'monthly' | 'annual' | 'other';
  /** Store price, e.g. "£39.99". */
  priceString: string;
  /** "/ week", "/ month", "/ year". */
  periodSuffix: string;
  /** Intro offer the user is eligible for, if any. */
  intro: { priceString: string; periodLabel: string } | null;
};

const cadenceOf = (pkg: PurchasesPackage): VipPackage['cadence'] => {
  switch (pkg.packageType) {
    case PACKAGE_TYPE.WEEKLY: return 'weekly';
    case PACKAGE_TYPE.MONTHLY: return 'monthly';
    case PACKAGE_TYPE.ANNUAL: return 'annual';
    default: {
      // Custom package ids: fall back to the product's ISO-8601 period.
      const p = pkg.product.subscriptionPeriod ?? '';
      if (p === 'P1W' || p === 'P7D') return 'weekly';
      if (p === 'P1M') return 'monthly';
      if (p === 'P1Y') return 'annual';
      return 'other';
    }
  }
};

const SUFFIX: Record<VipPackage['cadence'], string> = {
  weekly: '/ week', monthly: '/ month', annual: '/ year', other: '',
};

const unitLabel = (unit: string, n: number): string => {
  const u = unit.toUpperCase();
  const word = u === 'DAY' ? 'day' : u === 'WEEK' ? 'week' : u === 'MONTH' ? 'month' : u === 'YEAR' ? 'year' : unit.toLowerCase();
  return n === 1 ? `first ${word}` : `first ${n} ${word}s`;
};

/**
 * Intro offers only apply to people who never subscribed in that group before.
 * iOS: ask StoreKit. Android: Google only attaches an intro price to the
 * product when the user is eligible (the eligibility API always says UNKNOWN).
 */
const eligibleIntroIds = async (products: PurchasesStoreProduct[]): Promise<Set<string>> => {
  const withIntro = products.filter((p) => p.introPrice);
  if (withIntro.length === 0) return new Set();
  if (Platform.OS !== 'ios') return new Set(withIntro.map((p) => p.identifier));
  try {
    const res = await Purchases.checkTrialOrIntroductoryPriceEligibility(withIntro.map((p) => p.identifier));
    return new Set(
      Object.entries(res)
        .filter(([, v]) => v.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE)
        .map(([id]) => id),
    );
  } catch {
    return new Set(); // unknown → show the regular price only
  }
};

const toVipPackages = async (offering: PurchasesOffering | null | undefined): Promise<VipPackage[]> => {
  if (!offering) return [];
  const pkgs = offering.availablePackages;
  const eligible = await eligibleIntroIds(pkgs.map((p) => p.product));
  const order: Record<VipPackage['cadence'], number> = { weekly: 0, monthly: 1, annual: 2, other: 3 };
  return pkgs
    .map((pkg): VipPackage => {
      const cadence = cadenceOf(pkg);
      const ip = pkg.product.introPrice;
      return {
        pkg,
        cadence,
        priceString: pkg.product.priceString,
        periodSuffix: SUFFIX[cadence],
        intro: ip && eligible.has(pkg.product.identifier)
          ? { priceString: ip.priceString, periodLabel: unitLabel(ip.periodUnit, ip.periodNumberOfUnits * Math.max(1, ip.cycles)) }
          : null,
      };
    })
    .sort((a, b) => order[a.cadence] - order[b.cadence]);
};

/** Regular VIP plans: the packages of the current offering. */
export const getVipPackages = async (): Promise<VipPackage[]> => {
  if (!(await whenReady())) return [];
  try {
    const offerings = await Purchases.getOfferings();
    return await toVipPackages(offerings.current);
  } catch (e) {
    if (__DEV__) console.warn('getVipPackages failed', e);
    return [];
  }
};

export type DiscountOffer = {
  /** Discounted package to buy. */
  offer: VipPackage;
  /** What the user pays now: the intro price if any, else the package price. */
  discountedPriceString: string;
  /** Regular price of the same plan, for the strikethrough. */
  regularPriceString: string | null;
  /** e.g. "25% OFF"; null when there's no regular price to compare with. */
  discountLabel: string | null;
  /** e.g. "Weekly · first week" or "Monthly · per month". */
  caption: string;
};

/**
 * The special-offer paywall: first package of the `discount` offering, plus
 * the regular price of the same cadence from the current offering. Null when
 * no discount offering is set up, so the entry point can be hidden.
 */
export const getDiscountOffer = async (): Promise<DiscountOffer | null> => {
  if (!(await whenReady())) return null;
  try {
    const offerings = await Purchases.getOfferings();
    const [offer] = await toVipPackages(offerings.all[DISCOUNT_OFFERING_ID]);
    if (!offer) return null;
    const regular = offerings.current?.availablePackages.find((p) => cadenceOf(p) === offer.cadence);
    const product = offer.pkg.product;
    const ip = offer.intro ? product.introPrice : null;
    const nowPrice = ip ? ip.price : product.price;
    const regularPrice = regular?.product.price ?? null;
    const pct = regularPrice && regularPrice > nowPrice ? Math.round((1 - nowPrice / regularPrice) * 100) : 0;
    const title = { weekly: 'Weekly', monthly: 'Monthly', annual: 'Annual', other: 'VIP' }[offer.cadence];
    return {
      offer,
      discountedPriceString: offer.intro?.priceString ?? offer.priceString,
      regularPriceString: regular?.product.priceString ?? null,
      discountLabel: pct > 0 ? `${pct}% OFF` : null,
      caption: `${title} · ${offer.intro ? offer.intro.periodLabel : offer.periodSuffix.replace('/ ', 'per ')}`,
    };
  } catch (e) {
    if (__DEV__) console.warn('getDiscountOffer failed', e);
    return null;
  }
};

/** Buys a VIP package and returns whether the VIP entitlement is now active. */
export const purchaseVipPackage = async (pkg: PurchasesPackage): Promise<boolean> => {
  const { customerInfo } = await Purchases.purchasePackage(pkg);
  publishVip(customerInfo);
  return hasVipEntitlement(customerInfo);
};

export const restorePurchases = async (): Promise<CustomerInfo> => {
  const info = await Purchases.restorePurchases();
  publishVip(info);
  return info;
};

export const hasVipEntitlement = (info: CustomerInfo | null): boolean => {
  if (!info) return false;
  return !!info.entitlements.active[VIP_ENTITLEMENT];
};

export const getCustomerInfo = async (): Promise<CustomerInfo | null> => {
  if (!(await whenReady())) return null;
  try { return await Purchases.getCustomerInfo(); } catch { return null; }
};

/** Opens the store's subscription management page. */
export const openManageSubscription = async (): Promise<void> => {
  const info = await getCustomerInfo();
  const fallback = Platform.OS === 'ios'
    ? 'https://apps.apple.com/account/subscriptions'
    : 'https://play.google.com/store/account/subscriptions';
  await Linking.openURL(info?.managementURL ?? fallback);
};

export const logOutPurchases = async (): Promise<void> => {
  if (shouldUseMock() || !configured) return;
  lastVip = null;
  try { await Purchases.logOut(); } catch { /* no-op */ }
};
