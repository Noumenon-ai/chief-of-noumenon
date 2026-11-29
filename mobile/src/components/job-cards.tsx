import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/text';
import { useApi } from '@/lib/use-api';
import { jobMessages } from '@/lib/job-messages';
import type { WorkspaceJob } from '@/lib/jobs';
import { radius, touch, useStyles, type Palette } from '@/lib/theme';

const t = (key: string) => jobMessages[key as keyof typeof jobMessages] ?? key;

export function JobCards({ threadId }: { threadId: number }) {
  const api = useApi(), styles = useStyles(createStyles);
  const [jobs, setJobs] = useState<WorkspaceJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [tick, setTick] = useState(0);
  const [changing, setChanging] = useState<number | null>(null), [correction, setCorrection] = useState('');
  useEffect(() => {
    if (!api) return;
    let live = true;
    const load = () => api.listJobs(threadId).then(value => { if (live) { setJobs(value); setError(null); } }, () => { if (live) setError(t('jobs.error')); });
    void load(); const timer = setInterval(() => void load(), 3000);
    return () => { live = false; clearInterval(timer); };
  }, [api, threadId, tick]);
  async function act(job: WorkspaceJob, action: 'approve' | 'change' | 'cancel') {
    if (!api || busy) return;
    setBusy(true); setError(null);
    try {
      const updated = await api.answerJob(job.id, action, correction);
      setJobs(current => current?.map(item => item.id === job.id ? updated : item) ?? [updated]);
      setChanging(null); setCorrection(''); setTick(n => n + 1);
    } catch { setError(t('jobs.error')); }
    finally { setBusy(false); }
  }
  return <View>
    {jobs === null && !error ? <ActivityIndicator accessibilityLabel={t('jobs.title')} /> : null}
    {error ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => setTick(n => n + 1)}><Text style={styles.warning}>{error}</Text></Pressable> : null}
    {jobs?.map(job => <View key={job.id} style={styles.card}>
      <Text style={styles.title}>{t('jobs.card').replace('{id}', String(job.id))} · {t(`jobs.status.${job.status}`)}</Text>
      <Text style={styles.text} selectable>{job.goal}</Text>
      {job.error ? <Text style={styles.warning}>{job.error}</Text> : null}
      {job.summary ? <Text style={styles.text} selectable>{job.summary}</Text> : null}
      {job.status === 'waiting_for_approval' ? <>
        <Text style={styles.text} selectable>{job.plan}</Text>
        <Text style={styles.note}>{t('jobs.approvalHelp')}</Text>
        {changing === job.id ? <TextInput accessibilityLabel={t('jobs.correction')} multiline maxLength={20000} style={styles.input} value={correction} onChangeText={setCorrection} /> : null}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={() => void act(job, 'approve')}><Text style={styles.link}>{t('jobs.approve')}</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.button} disabled={busy || (changing === job.id && !correction.trim())} onPress={() => changing === job.id ? void act(job, 'change') : setChanging(job.id)}><Text style={styles.link}>{t(changing === job.id ? 'jobs.replan' : 'jobs.change')}</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={() => void act(job, 'cancel')}><Text style={styles.link}>{t('jobs.cancel')}</Text></Pressable>
        </View>
      </> : null}
    </View>)}
  </View>;
}

const createStyles = (p: Palette) => StyleSheet.create({
  card: { padding: 12, marginVertical: 8, gap: 10, borderRadius: radius.card, borderWidth: 1, borderColor: p.warnBorder, backgroundColor: p.background },
  title: { color: p.text, fontSize: 16, fontWeight: '600' },
  text: { color: p.text, fontSize: 15 }, note: { color: p.muted, fontSize: 13 }, warning: { color: p.warnText, fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: touch.min, minWidth: touch.min, justifyContent: 'center', padding: 8 },
  link: { color: p.accentText, fontSize: 15 },
  input: { minHeight: touch.min, borderWidth: 1, borderColor: p.warnBorder, borderRadius: radius.field, padding: 8, color: p.text },
});
