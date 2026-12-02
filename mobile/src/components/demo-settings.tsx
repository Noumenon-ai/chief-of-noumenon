import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/form';
import { Text } from '@/components/text';
import { attentionMessages } from '@/lib/attention-messages';
import { useDemo } from '@/lib/demo-context';
import { demoText } from '@/lib/demo-messages';
import { touch, useStyles, type Palette } from '@/lib/theme';

// Settings while the demo is on: what the demo is and the two ways out. There is no server, device or sign-in to show.
export function DemoSettings() {
  const styles = useStyles(createStyles);
  const router = useRouter();
  const demo = useDemo();
  const rtl = demo.language === 'he';
  const words = [styles.body, rtl && styles.rtlText];
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={rtl && styles.rtl}>
        <Text accessibilityRole="header" style={[styles.title, rtl && styles.rtlText]}>
          {demoText('demo.settingsTitle', demo.language)}
        </Text>
        <Text style={words}>{demoText('demo.settingsBody', demo.language)}</Text>
        <Text style={words}>{demoText('demo.settingsNext', demo.language)}</Text>
      </View>
      {/* Both leave the demo for the pairing screen: pairing never happens inside it. */}
      <Button label={demoText('demo.pair', demo.language)} onPress={demo.exit} />
      <Button kind="secondary" label={demoText('demo.exit', demo.language)} onPress={demo.exit} />
      <Pressable accessibilityRole="link" style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => router.push('/agents')}>
        <Text style={styles.rowText}>Agents</Text>
        <Text style={styles.value}>{demoText('demo.bots', demo.language)}</Text>
      </Pressable>
      <Pressable accessibilityRole="link" style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => router.push('/notifications')}>
        <Text style={styles.rowText}>{attentionMessages['away.notifications']}</Text>
      </Pressable>
    </ScrollView>
  );
}

const createStyles = (p: Palette) =>
  StyleSheet.create({
    container: { padding: 20, gap: 12 },
    rtl: { direction: 'rtl' },
    rtlText: { writingDirection: 'rtl' },
    title: { fontSize: 20, fontWeight: '700', color: p.text },
    body: { fontSize: 16, color: p.text, marginTop: 8 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: touch.min, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.border },
    rowText: { fontSize: 16, fontWeight: '600', color: p.text },
    value: { fontSize: 16, color: p.text, flexShrink: 1 },
    pressed: { opacity: 0.7 },
  });
