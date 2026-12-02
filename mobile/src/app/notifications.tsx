import { View } from 'react-native';
import { AwaySummary } from '@/components/away-summary';
import { Text } from '@/components/text';
import { attentionMessages } from '@/lib/attention-messages';
import { useDemo } from '@/lib/demo-context';
import { demoText } from '@/lib/demo-messages';
import { useTheme } from '@/lib/theme';
export default function Notifications() {
  const theme = useTheme();
  const demo = useDemo();
  // The demo has nothing to notify about, and says so.
  if (demo.on) return <View><Text style={{ color: theme.text, fontSize: 16, padding: 16, writingDirection: demo.language === 'he' ? 'rtl' : 'auto' }}>{demoText('demo.notifications', demo.language)}</Text></View>;
  return <View><AwaySummary history /><Text style={{ color: theme.muted, padding: 16 }}>{attentionMessages['push.native']}</Text></View>;
}
