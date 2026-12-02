import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { useDemo } from '@/lib/demo-context';
import { demoText } from '@/lib/demo-messages';
import { radius, touch, useStyles, type Palette } from '@/lib/theme';

// The label every screen carries while the demo is on: what this is, and the way out. Never shown in the real app.
export function DemoBar() {
  const styles = useStyles(createStyles);
  const demo = useDemo();
  if (!demo.on) return null;
  const rtl = demo.language === 'he';
  return (
    <View style={[styles.bar, rtl && styles.rtl]} testID="demo-bar">
      <Text accessibilityRole="text" style={[styles.label, rtl && styles.rtlText]}>
        {demoText('demo.bar', demo.language)}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={demoText('demo.exit', demo.language)}
        accessibilityHint={demoText('demo.exitHint', demo.language)}
        hitSlop={SLOP}
        style={({ pressed }) => [styles.exit, pressed && styles.pressed]}
        onPress={demo.exit}
      >
        <Text style={styles.exitText}>{demoText('demo.exit', demo.language)}</Text>
      </Pressable>
    </View>
  );
}

/** Wraps a screen: the label on top while the demo is on, and nothing at all otherwise. */
export function DemoFrame({ children }: { children: ReactNode }) {
  const demo = useDemo();
  if (!demo.on) return children;
  return (
    <View style={frame.fill}>
      <DemoBar />
      <View style={frame.fill}>{children}</View>
    </View>
  );
}

// The button looks slim; the bar around it and this margin make the place to tap `touch.min` tall.
const EXIT_HEIGHT = 32;
const SLOP = (touch.min - EXIT_HEIGHT) / 2;

const frame = StyleSheet.create({ fill: { flex: 1 } });

const createStyles = (p: Palette) =>
  StyleSheet.create({
    bar: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: SLOP, backgroundColor: p.accent },
    rtl: { direction: 'rtl' },
    rtlText: { writingDirection: 'rtl' },
    label: { flex: 1, color: p.onAccent, fontSize: 13, fontWeight: '600' },
    exit: { minHeight: EXIT_HEIGHT, minWidth: touch.min, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: radius.round, borderWidth: 1, borderColor: p.onAccent },
    exitText: { color: p.onAccent, fontSize: 13, fontWeight: '600' },
    pressed: { opacity: 0.7 },
  });
