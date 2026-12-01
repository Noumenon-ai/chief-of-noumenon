import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { Button, Field, FormInput, SwitchRow } from '@/components/form';
import { useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { roleText as t } from '@/lib/role-messages';
import { useStyles, type Palette } from '@/lib/theme';
import type { Role, RoleItem } from '@/lib/roles';

export default function Roles() {
  const api = useApi(), router = useRouter(), { state } = useAuth(), styles = useStyles(createStyles);
  const { agent } = useLocalSearchParams<{ agent?: string }>();
  const manage = state.status === 'paired' && state.scopes.includes('manage');
  const [rows, setRows] = useState<Role[]>([]), [items, setItems] = useState<RoleItem[]>([]);
  const [selected, setSelected] = useState<number | null>(agent ? Number(agent) : null), [confirm, setConfirm] = useState<number | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(false), [notice, setNotice] = useState(false), [title, setTitle] = useState('');
  const [runError, setRunError] = useState(''), [queued, setQueued] = useState(false);
  const load = useCallback(async () => { if (!api) return; setLoading(true); setError(false); try { setRows(await api.listRoles()); setItems(selected ? await api.roleItems(selected) : []); } catch { setError(true); } finally { setLoading(false); } }, [api, selected]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  async function change(role: Role, status: Role['status']) { if (!api || busy) return; setBusy(true); setError(false); try { const saved = await api.roleState(role.agent_id, status, confirm === role.agent_id); setRows(rows.map(r => r.agent_id === saved.agent_id ? saved : r)); setConfirm(null); setNotice(true); } catch { setError(true); } finally { setBusy(false); } }
  async function runNow(role: Role, kind: 'check-in' | 'report') {
    if (!api || busy) return;
    setBusy(true); setRunError(''); setQueued(false);
    try { await api.runRole(role.agent_id, kind); setQueued(true); }
    catch (e) { setRunError(e instanceof Error && e.message ? e.message : t('roles.error')); }
    finally { setBusy(false); }
  }
  async function add() { if (!api || !selected || busy) return; setBusy(true); setError(false); try { await api.addRoleItem(selected, title); setTitle(''); setItems(await api.roleItems(selected)); setNotice(true); } catch { setError(true); } finally { setBusy(false); } }
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    {loading && <ActivityIndicator accessibilityLabel={t('roles.loading')} />}
    {error && <Text accessibilityRole="alert" style={styles.error}>{t('roles.error')}</Text>}
    {runError && <Text accessibilityRole="alert" style={styles.error}>{runError}</Text>}
    {queued && <Text accessibilityLiveRegion="polite" style={styles.text}>{t('roles.runQueued')}</Text>}
    {notice && <Text accessibilityLiveRegion="polite" style={styles.text}>{t('roles.updated')}</Text>}
    <Button label={t('roles.retry')} onPress={() => void load()} disabled={busy} />
    {!loading && !error && !rows.length && <Text style={styles.text}>{t('roles.empty')}</Text>}
    {rows.map(role => <View key={role.agent_id} style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>{role.agent_name} · {role.config.title}</Text>
      <Text style={styles.text}>{t(`roles.${role.status}`)}</Text>
      {role.missing_apps?.map(app => <Button key={app} label={t("roles.missingApp", {app})} onPress={async () => {
        if (state.status !== 'paired') return;
        try { await Linking.openURL(`${state.server}/apps/?app=${encodeURIComponent(app)}&agent=${role.agent_id}`); } catch { setError(true); }
      }} />)}
      {manage && !busy && <SwitchRow label={t('roles.switch')} value={role.status === 'on'} onValueChange={on => on ? setConfirm(role.agent_id) : void change(role, 'paused')} />}
      {manage && role.status !== 'off' && <Button label={t('roles.stop')} disabled={busy} onPress={() => void change(role, 'off')} />}
      {manage && <><Button label={t('roles.checkinNow')} disabled={busy || role.status === 'off'} onPress={() => void runNow(role, 'check-in')} /><Button label={t('roles.reportNow')} disabled={busy || role.status === 'off'} onPress={() => void runNow(role, 'report')} />{role.status === 'off' && <Text style={styles.text}>{t('roles.runOff')}</Text>}</>}
      {confirm === role.agent_id && <View style={styles.card}><Text style={styles.text}>{t('roles.confirmHelp', {count: role.config.max_items})}</Text><Text style={styles.text}>{role.checkin_summary} · {role.config.timezone}</Text><Text style={styles.text}>{role.config.any_time ? t('roles.anyTime') : `${role.config.days.map(d => t(`roles.day.${d}`)).join(', ')} ${role.config.start}–${role.config.end}`}</Text><Text style={styles.text}>{t(`roles.${role.config.report_frequency}`)} {role.config.report_frequency === 'weekly' ? t(`roles.day.${role.config.report_day}`) : ''} {role.config.report_time}</Text><Button label={t('roles.confirm')} disabled={busy} onPress={() => void change(role, 'on')} /><Button label={t('roles.cancel')} onPress={() => setConfirm(null)} /></View>}
      <Text style={styles.text}>{t('roles.next')}: {role.next_checkin ? new Date(role.next_checkin).toLocaleString() : t('roles.none')}</Text>
      <Text style={styles.text}>{t('roles.counts', {open:role.open_count, waiting:role.waiting_count})}</Text>
      {!!role.last_report_thread_id && <Button label={t('roles.lastReport')} onPress={() => router.push({pathname:'/thread/[id]', params:{id:String(role.last_report_thread_id)}})} />}
      <Button label={t('roles.job')} onPress={() => setSelected(selected === role.agent_id ? null : role.agent_id)} />
      {selected === role.agent_id && <View style={styles.card}>
        {role.config.duties.map((d, i) => <Text key={i} style={styles.text}>{d}</Text>)}
        <Field label={t('roles.todoTitle')}><FormInput accessibilityLabel={t('roles.todoTitle')} value={title} onChangeText={setTitle} maxLength={200} /></Field>
        <Button label={t('roles.add')} disabled={busy || !title.trim()} onPress={() => void add()} />
        {!items.length && <Text style={styles.text}>{t('roles.noTodos')}</Text>}
        {['backlog','ready','doing','waiting','review'].map(column => <View key={column}>{items.some(i => i.column_key === column) && <Text style={styles.heading}>{t(`roles.${column}`)}</Text>}{items.filter(i => i.column_key === column).map(item => <Text key={item.id} style={styles.text}>{item.title}</Text>)}</View>)}
      </View>}
    </View>)}
  </ScrollView>;
}
const createStyles = (p: Palette) => StyleSheet.create({content:{padding:16,gap:12},card:{padding:12,gap:8,borderWidth:1,borderColor:p.border,borderRadius:12},text:{color:p.text,fontSize:15},heading:{color:p.text,fontSize:17,fontWeight:'600'},error:{color:p.danger}});
