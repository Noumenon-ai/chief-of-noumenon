import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Button } from '@/components/form';
import { Text } from '@/components/text';
import { useApi } from '@/lib/use-api';
import { setupText as t, SETUP_STARTER } from '@/lib/bot-setup-messages';
import type { BotTemplate } from '@/lib/bot-tests';
import { useStyles, type Palette } from '@/lib/theme';

export function BotCreationChooser({ onClose }: { onClose: () => void }) {
  const api = useApi(), router = useRouter(), styles = useStyles(createStyles);
  const [lead, setLead] = useState<number | null | undefined>(undefined), [error, setError] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [templates, setTemplates] = useState<BotTemplate[] | null>(null), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!api) return;
    let live = true;
    Promise.all([api.setupTeam(), api.listAgents(), api.listEngines()]).then(([team, agents, engines]) => {
      const bot = agents.find(a => a.id === team.team?.lead_agent_id && ['claude', 'codex'].includes(a.provider));
      if (live) { setReason(engines.find(e => e.id === bot?.provider)?.reason ?? team.lead_ready.reason ?? null); setLead(team.enabled && team.lead_ready.ok && bot && engines.some(e => e.id === bot.provider && e.available) ? bot.id : null); setError(false); }
    }, () => { if (live) setError(true); });
    return () => { live = false; };
  }, [api, tick]);
  return <ScrollView contentContainerStyle={styles.card}>
    <Text style={styles.text}>{t('botSetup.help')}</Text>
    {lead === undefined && !error ? <ActivityIndicator accessibilityLabel={t('botSetup.checking')} /> : null}
    <Button label={t('botSetup.describe')} disabled={!lead || busy} onPress={async () => {
      if (!api || !lead) return; setBusy(true);
      try { const threads = await api.listThreads(); const thread = threads.find(item => item.agent_id === lead && !item.archived_at && item.session_state !== 'broken') ?? await api.createThread(lead); router.push({ pathname: '/thread/[id]', params: { id: String(thread.id), starter: SETUP_STARTER } }); onClose(); }
      catch { setError(true); } finally { setBusy(false); }
    }} />
    {lead === null ? <Text style={styles.text}>{t('botSetup.noLead')} {reason}</Text> : null}
    <Button label={t('botSetup.template')} disabled={busy} onPress={async () => {
      if (!api) return; setBusy(true);
      try { setTemplates((await api.botTemplates()).templates.filter(item => item.available)); } catch { setError(true); } finally { setBusy(false); }
    }} />
    {templates?.length === 0 ? <Text style={styles.text}>{t('botSetup.emptyTemplates')}</Text> : null}
    {templates?.map(template => <Button key={template.id} label={template.name} onPress={() => { router.push({ pathname: '/agents/[id]', params: { id: 'new', template: template.id } }); onClose(); }} />)}
    <Button label={t('botSetup.form')} onPress={() => { router.push({ pathname: '/agents/[id]', params: { id: 'new' } }); onClose(); }} />
    {error ? <><Text style={styles.text} accessibilityRole="alert">{t('botSetup.error')}</Text><Button label={t('botSetup.retry')} onPress={() => setTick(n => n + 1)} /></> : null}
    <Button label={t('botSetup.cancel')} onPress={onClose} />
  </ScrollView>;
}
const createStyles = (p: Palette) => StyleSheet.create({ card: { padding: 16, gap: 10 }, text: { color: p.text, fontSize: 15 } });
