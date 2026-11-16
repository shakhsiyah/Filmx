import React from 'react';
import { FlatList, StyleSheet, View, ViewStyle } from 'react-native';
import { spacing } from '@/theme/spacing';

type Props<T> = {
  data: T[];
  renderItem: (item: T, index: number) => React.ReactElement;
  keyExtractor: (item: T, index: number) => string;
  contentStyle?: ViewStyle;
  gap?: number;
  horizontalPadding?: number;
};

export function Carousel<T>({
  data,
  renderItem,
  keyExtractor,
  contentStyle,
  gap = spacing.md,
  horizontalPadding = spacing.lg,
}: Props<T>) {
  return (
    <FlatList
      horizontal
      showsHorizontalScrollIndicator={false}
      data={data}
      keyExtractor={keyExtractor}
      contentContainerStyle={[{ paddingHorizontal: horizontalPadding, gap }, contentStyle]}
      renderItem={({ item, index }) => <View>{renderItem(item, index)}</View>}
      removeClippedSubviews
    />
  );
}

export const carouselStyles = StyleSheet.create({});
