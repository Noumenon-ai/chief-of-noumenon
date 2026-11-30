import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { useApi } from '@/lib/use-api';
import { attentionMessages } from '@/lib/attention-messages';
import { subscribeActivity, type AwaySummary as Summary } from '@/lib/attention';
import { radius, touch, useStyles, type Palette } from '@/lib/theme';
const t = (key: string) => attentionMessages[key as keyof typeof attentionMessages] ?? key;
const kind = (value: string) => `away.kind.${value}` in attentionMessages ? `away.kind.${value}` : 'away.kind.other';

export function AwaySummary({ history = false }: { history?: boolean }) {
  const api = useApi(), router = useRouter(), styles = useStyles(createStyles);
  const [data, setData] = useState<Summary | null>(null), [error, setError] = useState(false), [offset, setOffset] = useState(0);
  const alive = useRef(false), requestId = useRef(0);
  const load = useCallback(async () => {
    if (!api || AppState.currentState !== 'active') return;
    const current = ++requestId.current;
    try {
      await api.recordActivity();
      let result = await api.awaySummary(history);
      if (history) result = await api.attentionEvents(result.since || new Date(Date.now() - 86400000).toISOString(), result.until || new Date().toISOString(), offset);
      if (alive.current && current === requestId.current) { setData(result); setError(false); }
    } catch { if (alive.current && current === requestId.current) setError(true); }
  }, [api, history, offset]);
  useFocusEffect(useCallback(() => {
    alive.current = true;
    void load();
    const unsubscribe = subscribeActivity(() => { void load(); });
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => { alive.current = false; listener.remove(); unsubscribe(); };
  }, [load]));
  if (data?.total === 0 && !history && !error) return null;
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>{t('away.title')}{data ? ` · ${data.total}` : ''}</Text>
    {error ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => void load()}><Text style={styles.warning}>{t('away.error')}</Text></Pressable> : !data ? <ActivityIndicator accessibilityLabel={t('away.loading')} /> : data.total === 0 ? <Text style={styles.text}>{t('away.empty')}</Text> : <ScrollView style={styles.list}>
      {data.items.map((item, index) => <View key={item.key}>
        {(index === 0 || data.items[index-1].kind !== item.kind) && <Text style={styles.title}>{t(kind(item.kind))}{data.counts?.[item.kind] ? ` (${data.counts[item.kind]})` : ''}</Text>}
        <Pressable accessibilityRole="link" style={styles.button} onPress={() => item.thread_id ? router.push({ pathname: '/thread/[id]', params: { id: String(item.thread_id) } }) : router.push('/notifications')}>
          <Text style={item.needs_owner ? styles.warning : styles.text}>{item.needs_owner ? `${t('away.need')} · ` : ''}{item.bot || t('away.bot')} · {item.title || (t(`away.status.${item.status}`) === `away.status.${item.status}` ? t(kind(item.kind)) : t(`away.status.${item.status}`))} · {new Date(item.at).toLocaleString()}</Text>
        </Pressable>
      </View>)}
    </ScrollView>}
    {!history && <View style={styles.actions}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={async () => { try { await api?.dismissAway(); requestId.current++; setData({ items: [], total: 0, more: 0 }); } catch { setError(true); } }}><Text style={styles.link}>{t('away.dismiss')}</Text></Pressable>
      <Pressable accessibilityRole="link" style={styles.button} onPress={() => router.push('/notifications')}><Text style={styles.link}>{data?.more ? t('away.more').replace('{count}', String(data.more)) : t('away.all')}</Text></Pressable>
    </View>}
    {history && <View style={styles.actions}>
      <Pressable accessibilityRole="button" style={styles.button} disabled={!offset} onPress={() => setOffset(n => n - 50)}><Text style={styles.link}>{t('away.previous')}</Text></Pressable>
      <Pressable accessibilityRole="button" style={styles.button} disabled={!data?.more} onPress={() => setOffset(n => n + 50)}><Text style={styles.link}>{t('away.next')}</Text></Pressable>
    </View>}
  </View>;
}
const createStyles = (p: Palette) => StyleSheet.create({
  card: { padding: 12, margin: 8, gap: 8, borderRadius: radius.card, borderWidth: 1, borderColor: p.border, backgroundColor: p.background },
  title: { color: p.text, fontSize: 15, fontWeight: '600' }, text: { color: p.text, fontSize: 14 },
  warning: { color: p.warnText, fontSize: 14 }, link: { color: p.accentText, fontSize: 14 },
  button: { minHeight: touch.min, minWidth: touch.min, justifyContent: 'center', padding: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, list: { maxHeight: 220 },
});
