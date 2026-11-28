import React, { useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { VIP_PLANS } from '@/data';
import { useAppStore } from '@/store/useAppStore';
import { useBranding } from '@/services/branding';

const PERKS = [
  { icon: 'infinite', title: 'Unlock all episodes', body: 'Stream every drama, every episode — no coins required.' },
  { icon: 'flash', title: 'Early access', body: 'Watch new episodes 24 hours before everyone else.' },
  { icon: 'download', title: 'Download for offline', body: 'Bring your favourites on the plane, the train, the gym.' },
  { icon: 'ban', title: 'Ad-free', body: 'Skip every pre-roll and mid-roll ad.' },
  { icon: 'ribbon', title: 'VIP-only premieres', body: 'Monthly exclusives you won’t find anywhere else.' },
  { icon: 'cloud-done', title: 'HD streaming', body: 'Highest quality video on every device.' },
] as const;

export default function VipScreen() {
  const { colors } = useTheme();
  const branding = useBranding();
  const vipActive = useAppStore((s) => s.user.vipStatus === 'active');
  const activateVip = useAppStore((s) => s.activateVip);
  const [selected, setSelected] = useState(VIP_PLANS.find((p) => p.featured)?.id ?? VIP_PLANS[0].id);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
    },
    hero: {
      marginHorizontal: spacing.lg,
      borderRadius: radius.lg,
      paddingVertical: spacing.xxl,
      paddingHorizontal: spacing.lg,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: 'rgba(245,197,66,0.3)',
    },
    vipBadge: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      backgroundColor: colors.gold,
      paddingHorizontal: spacing.md, paddingVertical: 6,
      borderRadius: radius.pill,
    },
    activePill: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      marginTop: spacing.lg,
      backgroundColor: 'rgba(34,197,94,0.12)',
      paddingHorizontal: spacing.md, paddingVertical: 6,
      borderRadius: radius.pill,
      borderWidth: 1, borderColor: 'rgba(34,197,94,0.3)',
    },
    perksGrid: {
      flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md,
    },
    perkCard: {
      width: '47.5%',
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border,
      padding: spacing.md,
    },
    perkIcon: {
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: 'rgba(245,197,66,0.14)',
      alignItems: 'center', justifyContent: 'center',
      marginBottom: spacing.sm,
    },
    planCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border,
      gap: spacing.md,
    },
    planCardActive: {
      borderColor: colors.gold,
      backgroundColor: 'rgba(245,197,66,0.08)',
    },
    planCheck: {},
    planRadio: {
      width: 22, height: 22, borderRadius: 11,
      borderWidth: 2, borderColor: colors.borderStrong,
      alignItems: 'center', justifyContent: 'center',
    },
    bestPill: {
      backgroundColor: colors.gold,
      paddingHorizontal: 6, paddingVertical: 2,
      borderRadius: radius.sm,
    },
  }), [colors]);

  const plan = VIP_PLANS.find((p) => p.id === selected)!;

  const subscribe = () => {
    Alert.alert('Confirm subscription', `Start ${plan.title} plan for ${plan.price}${plan.priceSuffix}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start VIP',
        onPress: () => {
          activateVip();
          Alert.alert('You are VIP!', 'All episodes are now unlocked (demo).');
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="close" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">VIP Membership</Text>
        <Pressable hitSlop={10} onPress={() => Alert.alert('Restore purchases', 'No previous purchases found (demo).')}>
          <Text variant="caption" style={{ color: colors.gold, fontWeight: '700' }}>Restore</Text>
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Gold hero */}
        <LinearGradient
          colors={['#3b2c08', '#1b1300', '#000']}
          locations={[0, 0.6, 1]}
          style={styles.hero}
        >
          <View style={styles.vipBadge}>
            <Ionicons name="star" size={16} color="#0A0A0C" />
            <Text variant="caption" style={{ color: '#0A0A0C', fontWeight: '900', letterSpacing: 1.5 }}>{branding.appDisplayName} VIP</Text>
          </View>
          <Text variant="display" align="center" style={{ marginTop: spacing.lg, color: colors.onMedia }}>Unlock every drama.</Text>
          <Text variant="body" align="center" style={{ marginTop: spacing.sm, maxWidth: 320, color: colors.onMediaMuted }}>
            One subscription. Every short drama. No coins, no ads, no limits.
          </Text>
          {vipActive ? (
            <View style={styles.activePill}>
              <Ionicons name="checkmark-circle" size={14} color={colors.success} />
              <Text variant="caption" style={{ color: colors.success, fontWeight: '700' }}>Your VIP is active</Text>
            </View>
          ) : null}
        </LinearGradient>

        {/* Perks */}
        <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xl }}>
          <View style={styles.perksGrid}>
            {PERKS.map((p) => (
              <View key={p.title} style={styles.perkCard}>
                <View style={styles.perkIcon}>
                  <Ionicons name={p.icon as any} size={20} color={colors.gold} />
                </View>
                <Text variant="bodyBold">{p.title}</Text>
                <Text variant="small" muted style={{ marginTop: 2 }}>{p.body}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Plans */}
        <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xxl, gap: spacing.md }}>
          <Text variant="h3">Choose your plan</Text>
          {VIP_PLANS.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => setSelected(p.id)}
              style={[styles.planCard, selected === p.id && styles.planCardActive]}
            >
              <View style={styles.planCheck}>
                <View style={[styles.planRadio, selected === p.id && { borderColor: colors.gold, backgroundColor: colors.gold }]}>
                  {selected === p.id ? <Ionicons name="checkmark" size={14} color="#000" /> : null}
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Text variant="bodyBold">{p.title}</Text>
                  {p.featured ? (
                    <View style={styles.bestPill}>
                      <Text variant="small" style={{ color: '#000', fontWeight: '800' }}>POPULAR</Text>
                    </View>
                  ) : null}
                  {p.savings ? (
                    <Text variant="small" style={{ color: colors.success, fontWeight: '700' }}>{p.savings}</Text>
                  ) : null}
                </View>
                <Text variant="small" muted style={{ marginTop: 2 }}>
                  {p.perks.slice(0, 2).join(' · ')}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text variant="title">{p.price}</Text>
                <Text variant="small" muted>{p.priceSuffix}</Text>
              </View>
            </Pressable>
          ))}

          <Button
            title={vipActive ? 'Manage subscription' : `Start ${plan.title} · ${plan.price}${plan.priceSuffix}`}
            variant="gold"
            onPress={subscribe}
            fullWidth
            size="lg"
            style={{ marginTop: spacing.md }}
          />
          <Text variant="small" muted align="center">
            Cancel anytime. Mocked payment flow for this UI review build.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

