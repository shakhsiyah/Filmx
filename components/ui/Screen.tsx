import React from 'react';
import { View, StyleSheet, ViewStyle, StatusBar, ScrollView, ScrollViewProps } from 'react-native';
import { SafeAreaView, Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeContext';

type Props = {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  safe?: boolean;
  edges?: Edge[];
  style?: ViewStyle;
  contentStyle?: ViewStyle;
  background?: string;
  scrollProps?: ScrollViewProps;
};

export function Screen({
  children,
  scroll,
  padded,
  safe = true,
  edges,
  style,
  contentStyle,
  background,
  scrollProps,
}: Props) {
  const { colors, resolvedMode } = useTheme();
  const resolvedBackground = background ?? colors.bg;
  const Container = safe ? SafeAreaView : View;
  const inner = scroll ? (
    <ScrollView
      contentContainerStyle={[
        padded && styles.padded,
        { paddingBottom: 24 },
        contentStyle,
      ]}
      showsVerticalScrollIndicator={false}
      {...scrollProps}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, padded && styles.padded, contentStyle]}>{children}</View>
  );

  return (
    <Container
      edges={edges}
      style={[styles.flex, { backgroundColor: resolvedBackground }, style]}
    >
      <StatusBar barStyle={resolvedMode === 'light' ? 'dark-content' : 'light-content'} />
      {inner}
    </Container>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  padded: { paddingHorizontal: 16 },
});
