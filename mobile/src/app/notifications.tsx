import { View } from 'react-native';
import { AwaySummary } from '@/components/away-summary';
import { Text } from '@/components/text';
import { attentionMessages } from '@/lib/attention-messages';
import { useTheme } from '@/lib/theme';
export default function Notifications() {
  const theme = useTheme();
  return <View><AwaySummary history /><Text style={{ color: theme.muted, padding: 16 }}>{attentionMessages['push.native']}</Text></View>;
}
