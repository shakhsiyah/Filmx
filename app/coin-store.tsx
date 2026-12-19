import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert, ActivityIndicator, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';
import type { CoinPackage, CoinTransaction } from '@/data/types';
import type { PurchasesStoreProduct } from 'react-native-purchases';
import * as purchases from '@/services/purchases';
import * as monetisation from '@/services/monetisation';
import { getSession } from '@/services/auth';
import { useAppStore } from '@/store/useAppStore';
import { shouldUseMock } from '@/lib/env';

// After a store purchase the coins are credited by the RevenueCat webhook, so
// they reach the wallet a moment later. Poll the wallet until they show up.
const CREDIT_POLL_MS = 1500;
const CREDIT_POLL_TRIES = 12;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function CoinStoreScreen() {
  const { colors } = useTheme();
  const coins = useAppStore((s) => s.user.coins);
  const addCoins = useAppStore((s) => s.addCoins);
  const hydrateFromServices = useAppStore((s) => s.hydrateFromServices);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
    },
    balanceCard: {
      marginHorizontal: spacing.lg, marginTop: spacing.md,
      borderRadius: radius.lg, padding: spacing.lg,
      borderWidth: 1, borderColor: colors.border,
    },
    vipTeaser: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      marginTop: spacing.lg,
      backgroundColor: 'rgba(245,197,66,0.08)',
      borderRadius: radius.md,
      padding: spacing.md,
      borderWidth: 1, borderColor: 'rgba(245,197,66,0.3)',
    },
    packGrid: {
      flexDirection: 'row', flexWrap: 'wrap',
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    packCard: {
      width: '47%',
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border,
      padding: spacing.md,
      alignItems: 'center',
      position: 'relative',
      overflow: 'hidden',
    },
    packCardActive: {
      borderColor: colors.brand,
      backgroundColor: 'rgba(229,9,20,0.08)',
    },
    ribbon: {
      position: 'absolute',
      top: 0, left: 0, right: 0,
      backgroundColor: colors.gold,
      paddingVertical: 4, alignItems: 'center',
    },
    priceChip: {
      marginTop: spacing.md,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: radius.sm,
    },
    txRow: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      padding: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border,
    },
    txIcon: {
      width: 36, height: 36, borderRadius: 18,
      alignItems: 'center', justifyContent: 'center',
    },
  }), [colors]);
  const [packages, setPackages] = useState<CoinPackage[]>([]);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState(false);
  // Store products by SKU. Real builds only offer packs the store knows, at
  // the store's (localised) price; mock builds keep the demo catalog.
  const realStore = !shouldUseMock();
  const [products, setProducts] = useState<Record<string, PurchasesStoreProduct>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getSession();
        const [catalog, txs] = await Promise.all([
          monetisation.listCoinPackages(),
          session ? monetisation.listCoinTransactions(session.userId, 5) : Promise.resolve([]),
        ]);
        const storeProducts = realStore
          ? await purchases.getCoinProducts(catalog.map((p) => p.sku).filter((s): s is string => !!s))
          : {};
        const pkgs = realStore
          ? catalog
              .filter((p) => p.sku && storeProducts[p.sku])
              .map((p) => ({ ...p, price: storeProducts[p.sku!].priceString }))
          : catalog;
        if (cancelled) return;
        setProducts(storeProducts);
        setPackages(pkgs);
        setTransactions(txs);
        setSelected(pkgs[1]?.id ?? pkgs[0]?.id ?? null);
      } catch (e) {
        if (__DEV__) console.warn('Coin store load failed', e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const pkg = packages.find((p) => p.id === selected) ?? packages[0];

  const refreshWallet = async (userId: string) => {
    await hydrateFromServices(userId);
    setTransactions(await monetisation.listCoinTransactions(userId, 5));
  };

  const purchase = async () => {
    if (!pkg || buying) return;
    const total = pkg.coins + pkg.bonus;

    if (!realStore) {
      // Mock build: no store, just bump the local balance.
      addCoins(total);
      Alert.alert('Purchase successful', `${total} coins added to your wallet (demo).`);
      return;
    }

    const session = await getSession();
    if (!session) {
      Alert.alert('Not signed in', 'Please sign in before buying coins.');
      return;
    }
    const product = pkg.sku ? products[pkg.sku] : undefined;
    if (!product) {
      Alert.alert('Not available', 'This coin pack is not available right now. Please try again later.');
      return;
    }

    setBuying(true);
    try {
      // The store shows its own confirmation sheet, so no Alert here.
      await purchases.purchaseCoinProduct(product);
    } catch (err) {
      setBuying(false);
      if (purchases.isUserCancelled(err)) return;
      const msg = err instanceof Error ? err.message : String(err);
      Alert.alert('Purchase failed', msg);
      return;
    }

    // Paid. The webhook credits the coins server-side; wait for them so the
    // balance the user sees is the stored one.
    try {
      const before = useAppStore.getState().user.coins;
      for (let i = 0; i < CREDIT_POLL_TRIES; i++) {
        await sleep(CREDIT_POLL_MS);
        // Only read the wallet row here; a full hydrate reloads the catalogue
        // and makes each try take several seconds.
        const wallet = await monetisation.getWallet(session.userId).catch(() => null);
        if ((wallet?.balance ?? 0) >= before + total) {
          await refreshWallet(session.userId);
          Alert.alert('Purchase successful', `${total.toLocaleString()} coins added to your wallet.`);
          return;
        }
      }
      Alert.alert(
        'Purchase received',
        'Your coins are on the way and will appear in your wallet shortly.',
      );
    } finally {
      setBuying(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="close" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Coin Store</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Balance hero */}
        <LinearGradient colors={['#2a1a06', '#0A0A0C']} style={styles.balanceCard}>
          <View>
            <Text variant="overline" style={{ color: colors.onMediaMuted }}>CURRENT BALANCE</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 }}>
              <Ionicons name="logo-usd" size={28} color={colors.coin} />
              <Text variant="display" style={{ color: colors.coin }}>{coins.toLocaleString()}</Text>
            </View>
            <Text variant="caption" style={{ marginTop: 4, color: colors.onMediaMuted }}>Coins never expire.</Text>
          </View>
          <View style={styles.vipTeaser}>
            <Ionicons name="star" size={20} color={colors.gold} />
            <View style={{ flex: 1 }}>
              <Text variant="caption" style={{ fontWeight: '700', color: colors.onMedia }}>Prefer unlimited?</Text>
              <Text variant="small" style={{ color: colors.onMediaMuted }}>Go VIP and skip the coin spend.</Text>
            </View>
            <Button title="Try VIP" variant="gold" size="sm" onPress={() => router.push('/vip')} />
          </View>
        </LinearGradient>

        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Choose a coin pack" subtitle="Pay once. Use any time." />
          {loading && (
            <View style={{ paddingVertical: spacing.xl, alignItems: 'center' }}>
              <ActivityIndicator color={colors.brand} />
            </View>
          )}
          <View style={styles.packGrid}>
            {packages.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => setSelected(p.id)}
                style={[styles.packCard, selected === p.id && styles.packCardActive]}
              >
                {p.bestValue ? (
                  <View style={styles.ribbon}><Text variant="small" style={{ fontWeight: '800', color: '#000' }}>BEST VALUE</Text></View>
                ) : p.popular ? (
                  <View style={[styles.ribbon, { backgroundColor: colors.brand }]}><Text variant="small" style={{ fontWeight: '800', color: colors.text }}>POPULAR</Text></View>
                ) : null}
                <Ionicons name="logo-usd" size={28} color={colors.coin} />
                <Text variant="h2" style={{ marginTop: 4 }}>{p.coins.toLocaleString()}</Text>
                {p.bonus > 0 ? (
                  <Text variant="small" style={{ color: colors.success, fontWeight: '700' }}>+{p.bonus} bonus</Text>
                ) : (
                  <Text variant="small" muted>&nbsp;</Text>
                )}
                <View style={styles.priceChip}>
                  <Text variant="bodyBold">{p.price}</Text>
                </View>
              </Pressable>
            ))}
          </View>

          {pkg && (
            <Button
              title={buying ? 'Processing…' : `Buy ${pkg.coins + pkg.bonus} coins for ${pkg.price}`}
              onPress={purchase}
              disabled={buying}
              fullWidth
              size="lg"
              style={{ marginHorizontal: spacing.lg, marginTop: spacing.lg }}
            />
          )}
          {!loading && packages.length === 0 ? (
            <Text variant="small" muted align="center" style={{ marginTop: spacing.sm, paddingHorizontal: spacing.lg }}>
              Coin packs aren't available right now. Please try again later.
            </Text>
          ) : (
            <Text variant="small" muted align="center" style={{ marginTop: spacing.sm, paddingHorizontal: spacing.lg }}>
              {realStore
                ? `Payment is charged to your ${Platform.OS === 'ios' ? 'Apple' : 'Google Play'} account.`
                : 'Payments are mocked in this build.'}
            </Text>
          )}
        </View>

        {/* Transactions */}
        <View style={{ marginTop: spacing.xxxl }}>
          <SectionHeader title="Recent transactions" actionLabel="See all" onActionPress={() => router.push('/purchase-history')} />
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {transactions.map((t) => (
              <View key={t.id} style={styles.txRow}>
                <View style={[styles.txIcon, { backgroundColor: iconBg(t.type) }]}>
                  <Ionicons name={iconFor(t.type)} size={16} color={iconFg(t.type, colors)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyBold" numberOfLines={1}>{t.label}</Text>
                  <Text variant="small" muted>{new Date(t.timestamp).toLocaleString()}</Text>
                </View>
                <Text variant="bodyBold" style={{ color: t.amount > 0 ? colors.success : colors.danger }}>
                  {t.amount > 0 ? `+${t.amount}` : t.amount}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const iconFor = (type: string): any => (type === 'purchase' ? 'card' : type === 'reward' ? 'gift' : type === 'refund' ? 'return-up-back' : 'lock-closed');
const iconBg = (type: string) =>
  type === 'reward' ? 'rgba(245,197,66,0.14)' : type === 'purchase' ? 'rgba(34,197,94,0.14)' : 'rgba(229,9,20,0.14)';
const iconFg = (type: string, colors: AppColors) =>
  type === 'reward' ? colors.gold : type === 'purchase' ? colors.success : colors.brand;
