import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, FormInput } from '@/components/form';
import { Text } from '@/components/text';
import { useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { setupText as t } from '@/lib/bot-setup-messages';
import type { BotTest } from '@/lib/bot-tests';
import type { TranscriptItem } from '@/lib/transcript';
import { radius, useStyles, type Palette } from '@/lib/theme';

export function BotTestCard({ card, threadId }: { card: Extract<TranscriptItem, { kind: 'chat_card' }>; threadId?: number }) {
  const api = useApi(), styles = useStyles(createStyles), router = useRouter();
  const { state } = useAuth();
  const manage = state.status === 'paired' && state.scopes.includes('manage');
  const [test, setTest] = useState<BotTest | null>(null), [error, setError] = useState(false);
  const [sample, setSample] = useState<string | null>(null), [correction, setCorrection] = useState('');
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [tick, setTick] = useState(0);
  const [skipped, setSkipped] = useState(false);
  useEffect(() => {
    if (!api || !card.testId) return;
    let live = true;
    const load = () => api.botTest(card.testId!).then(value => { if (live) { setTest(value); setError(false); } }, () => { if (live) setError(true); });
    void load(); const timer = setInterval(() => void load(), 3000);
    return () => { live = false; clearInterval(timer); };
  }, [api, card.testId, tick]);
  async function act(action: 'run' | 'keep' | 'change') {
    if (!api || !test || busy) return;
    setBusy(true); setError(false);
    try { setTest(await api.answerBotTest(test.id, action, action === 'run' ? { sample: sample ?? test.sample } : action === 'change' ? { correction } : {})); setEditing(false); }
    catch { setError(true); } finally { setBusy(false); }
  }
  const finished = test && !['offered', 'starting', 'running'].includes(test.status);
  if (card.cardKind === 'bot_test' && finished && test.status !== 'failed') return null;
  return <View style={styles.card}>
    <Text style={styles.title}>{card.cardKind === 'connect' ? card.name : t('botSetup.test')}</Text>
    {card.cardKind === 'connect' ? <>
      <Text style={styles.text}>{card.answer || (skipped ? t('botSetup.skipped') : t('botSetup.access'))}</Text>
      {!card.answer && !skipped && state.status === 'paired' && <Button label={t('oneTap.phone')} disabled={busy} onPress={async () => {
        setError(false);
        try { await Linking.openURL(`${state.server}/chat/?thread=${threadId ?? ""}`); } catch { setError(true); }
      }} />}
      {!card.answer && !skipped && <Text style={styles.note}>{t('oneTap.privacy')}</Text>}
      {!card.answer && !skipped && <Button label={t('botSetup.skip')} disabled={!manage || busy} onPress={async () => {
        if (!api || !threadId) return; setBusy(true);
        try { await api.answerChatCard(threadId, card.cardId, -1); setSkipped(true); } catch { setError(true); } finally { setBusy(false); }
      }} />}
    </> : test ? <>
      <Text style={styles.text}>{test.name}</Text><Text style={styles.note}>{t('botSetup.readOnly')}</Text>
      {test.status === 'offered' ? <><FormInput accessibilityLabel={t('botSetup.sample')} value={sample ?? test.sample} onChangeText={setSample} maxLength={2000} lines={4} /><Button label={t('botSetup.test')} disabled={!manage || busy || !(sample ?? test.sample).trim()} onPress={() => void act('run')} /></> : null}
      {['starting', 'running'].includes(test.status) ? <Text style={styles.note}>{t('botSetup.running')}</Text> : null}
      {test.thread_id ? <Button label={t('botSetup.openTest')} onPress={() => router.push({ pathname: '/thread/[id]', params: { id: String(test.thread_id) } })} /> : null}
      {!test.current && finished ? <Text style={styles.note}>{t('botSetup.stale')}</Text> : null}
      {finished ? <><Text style={styles.title}>{t('botSetup.result')}</Text><Text style={styles.text} selectable>{test.answer || t('botSetup.failed')}</Text><Text style={styles.note}>{t(test.missing_apps.length ? 'botSetup.missing' : 'botSetup.noneMissing')} {test.missing_apps.join(', ')}</Text>
        {test.missing_apps.map(app => <Button key={app} label={`${t('oneTap.phone')}: ${app}`} onPress={async () => {
          if (state.status !== 'paired') return;
          try { await Linking.openURL(`${state.server}/apps/?app=${encodeURIComponent(app)}&agent=${test.agent_id}`); } catch { setError(true); }
        }} />)}
        {test.status === 'kept' ? <Text style={styles.text}>{t('botSetup.ready')}{test.routine_ids.length ? '\n' + t('botSetup.routine') : ''}</Text> : <Button label={t('botSetup.keep')} disabled={!manage || busy || !test.current || test.status !== 'succeeded'} onPress={() => void act('keep')} />}
        {test.status === 'changed' ? <Text style={styles.note}>{t('botSetup.changed')}</Text> : <Button label={t('botSetup.change')} disabled={!manage || busy} onPress={() => setEditing(true)} />}
        <Button label={t('botSetup.delete')} disabled onPress={() => undefined} />
      </> : null}
      {editing ? <><FormInput accessibilityLabel={t('botSetup.correction')} value={correction} onChangeText={setCorrection} maxLength={2000} lines={4} /><Button label={t('botSetup.sendCorrection')} disabled={busy || !correction.trim()} onPress={() => void act('change')} /></> : null}
      <Text style={styles.note}>{t('botSetup.access')}</Text>
    </> : !error ? <ActivityIndicator accessibilityLabel={t('botSetup.test')} /> : null}
    {busy ? <ActivityIndicator /> : null}
    {error ? <><Text style={styles.note} accessibilityRole="alert">{t('botSetup.error')}</Text><Button label={t('botSetup.retry')} onPress={() => setTick(n => n + 1)} /></> : null}
  </View>;
}

const createStyles = (p: Palette) => StyleSheet.create({
  card: { padding: 12, marginVertical: 8, gap: 10, borderRadius: radius.card, borderWidth: 1, borderColor: p.border, backgroundColor: p.background },
  title: { color: p.text, fontSize: 16, fontWeight: '600' }, text: { color: p.text, fontSize: 15 }, note: { color: p.muted, fontSize: 13 },
});

export function BotTestStatus({ agentId }: { agentId: number }) {
  const api = useApi(), router = useRouter(), styles = useStyles(createStyles);
  const [test, setTest] = useState<BotTest | null | undefined>(undefined), [error, setError] = useState(false), [tick, setTick] = useState(0);
  useEffect(() => { if (!api) return; let live = true; api.botTestStatus(agentId).then(value => { if (live) { setTest(value); setError(false); } }, () => { if (live) setError(true); }); return () => { live = false; }; }, [api, agentId, tick]);
  if (error) return <View><Text style={styles.note}>{t('botSetup.error')}</Text><Button label={t('botSetup.retry')} onPress={() => setTick(n => n + 1)} /></View>;
  if (test === undefined) return <ActivityIndicator accessibilityLabel={t('botSetup.test')} />;
  return <View><Text style={styles.note}>{t(test?.finished_at ? 'botSetup.tested' : 'botSetup.notTested')}{test?.finished_at ? ' · ' + new Date(test.finished_at).toLocaleString() : ''}</Text>{test?.thread_id ? <Button label={t('botSetup.openTest')} onPress={() => router.push({ pathname: '/thread/[id]', params: { id: String(test.thread_id) } })} /> : null}</View>;
}
