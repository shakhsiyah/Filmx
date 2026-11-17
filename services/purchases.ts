import { Platform } from 'react-native';
import Purchases, {
  CustomerInfo,
  PurchasesOffering,
  PurchasesPackage,
  LOG_LEVEL,
} from 'react-native-purchases';
import { shouldUseMock } from '@/lib/env';

const VIP_ENTITLEMENT = process.env.EXPO_PUBLIC_REVENUECAT_VIP_ENTITLEMENT ?? 'vip';

let configured = false;

/**
 * Initialise RevenueCat with the platform SDK key and link the current user.
 * Safe to call multiple times — subsequent calls just re-identify the user.
 */
export const configurePurchases = async (userId?: string): Promise<void> => {
  if (shouldUseMock()) return;

  const apiKey = Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  });
  if (!apiKey) return;

  if (!configured) {
    if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.DEBUG);
    Purchases.configure({ apiKey, appUserID: userId });
    configured = true;
  } else if (userId) {
    try { await Purchases.logIn(userId); } catch { /* no-op */ }
  }
};

export type VipOffering = {
  identifier: string;
  packages: PurchasesPackage[];
};

export const getVipOfferings = async (): Promise<VipOffering | null> => {
  if (shouldUseMock()) return null;
  try {
    const offerings = await Purchases.getOfferings();
    const current = offerings.current as PurchasesOffering | null;
    if (!current) return null;
    return { identifier: current.identifier, packages: current.availablePackages };
  } catch (e) {
    if (__DEV__) console.warn('getVipOfferings failed', e);
    return null;
  }
};

export const purchasePackage = async (pkg: PurchasesPackage): Promise<CustomerInfo> => {
  const { customerInfo } = await Purchases.purchasePackage(pkg);
  return customerInfo;
};

export const restorePurchases = async (): Promise<CustomerInfo> => {
  return Purchases.restorePurchases();
};

export const hasVipEntitlement = (info: CustomerInfo | null): boolean => {
  if (!info) return false;
  return !!info.entitlements.active[VIP_ENTITLEMENT];
};

export const getCustomerInfo = async (): Promise<CustomerInfo | null> => {
  if (shouldUseMock()) return null;
  try { return await Purchases.getCustomerInfo(); } catch { return null; }
};

export const logOutPurchases = async (): Promise<void> => {
  if (shouldUseMock() || !configured) return;
  try { await Purchases.logOut(); } catch { /* no-op */ }
};
