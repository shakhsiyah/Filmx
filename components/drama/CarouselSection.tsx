import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Carousel } from './Carousel';
import { DramaCard, DramaCardVariant } from './DramaCard';
import { Drama } from '@/data/types';
import { spacing } from '@/theme/spacing';

type Props = {
  title: string;
  subtitle?: string;
  dramas: Drama[];
  variant?: DramaCardVariant;
  showRanks?: boolean;
  onSeeAll?: () => void;
};

export function CarouselSection({ title, subtitle, dramas, variant, showRanks, onSeeAll }: Props) {
  if (!dramas.length) return null;
  return (
    <View style={styles.wrap}>
      <SectionHeader title={title} subtitle={subtitle} actionLabel={onSeeAll ? 'See all' : undefined} onActionPress={onSeeAll} />
      <Carousel
        data={dramas}
        keyExtractor={(d) => d.id}
        renderItem={(d, i) => (
          <DramaCard drama={d} variant={variant} rank={showRanks ? i + 1 : undefined} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: spacing.xxl,
  },
});
