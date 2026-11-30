"use client";
import { useCallback, useEffect, useState } from 'react';
import { attention, kindKey, pushKinds, type PushSettings as Settings, type SubscriptionRow } from '@/lib/attention';
import { useT } from '@/lib/use-i18n';
import { SettingsCard } from './SettingsCard';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Checkbox';
import { useSession } from '@/components/AuthGate';

function unavailable() {
  if (!window.isSecureContext) return 'push.https';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !matchMedia('(display-mode: standalone)').matches && !(navigator as Navigator & { standalone?: boolean }).standalone) return 'push.ios';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'push.unsupported';
  if (Notification.permission === 'denied') return 'push.denied';
  return '';
}

export function PushSettings() {
  const t = useT(), { session } = useSession();
  const [settings, setSettings] = useState<Settings | null>(null), [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [error, setError] = useState(false), [busy, setBusy] = useState(false), [success, setSuccess] = useState(''), [reason, setReason] = useState('');
  const enabled = session?.kind === 'browser' || session?.kind === 'device';
  const load = useCallback(async () => {
    if (!enabled) return;
    return Promise.all([attention.settings(), attention.subscriptions()]).then(([options, subscriptions]) => {
      setSettings(options); setRows(subscriptions); setReason(unavailable()); setError(false);
    }, () => { setError(true); });
  }, [enabled]);
  useEffect(() => { void load(); }, [load]);
  async function act(fn: () => Promise<unknown>, message = 'push.saved') {
    setBusy(true); setError(false); setSuccess('');
    try { await fn(); await load(); setSuccess(message); } catch { setError(true); } finally { setBusy(false); }
  }
  async function toggle(on: boolean) {
    if (!on) {
      for (const row of rows) await attention.remove(row.id);
      const registration = await navigator.serviceWorker.getRegistration();
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
      return;
    }
    // Called directly from a user gesture, before awaiting any server request.
    if (await Notification.requestPermission() !== 'granted') { setReason('push.denied'); return; }
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const { public_key } = await attention.key();
    const raw = atob(public_key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - public_key.length % 4) % 4));
    const applicationServerKey = Uint8Array.from(raw, c => c.charCodeAt(0));
    const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    await attention.subscribe(subscription);
  }
  if (!enabled) return null;
  return <SettingsCard title={t('push.title')} description={t('push.help')}>
    <div className="space-y-4" data-testid="push-settings">
      {error && <div role="alert">{t('push.error')} <Button className="min-h-11" onClick={() => void load()}>{t('away.retry')}</Button></div>}
      {success && <p role="status">{t(success)}</p>}
      {!settings && !error && <p role="status">{t('away.loading')}</p>}
      <p className="text-sm text-muted">{t('push.ios')}</p>
      {reason && <p role="status" className="text-sm">{t(reason)}</p>}
      <Switch className="min-h-11" label={t('push.title')} checked={rows.length > 0} disabled={busy || (!rows.length && !!reason) || !settings} onChange={e => void act(() => toggle(e.target.checked))} />
      {rows.length === 0 && settings && <p className="text-sm text-muted">{t('push.none')}</p>}
      {rows.map(row => <div key={row.id} className="min-w-0 space-y-2 border-t border-line pt-3 text-sm">
        <p className="break-all">{row.service}</p><p>{t('push.created', { date: new Date(row.created_at).toLocaleString() })}</p>
        {row.last_success_at && <p>{t('push.success', { date: new Date(row.last_success_at).toLocaleString() })}</p>}
        <p>{t('push.failures', { count: row.failure_count })}</p>
        <div className="flex flex-wrap gap-2"><Button className="min-h-11 whitespace-normal" disabled={busy} onClick={() => void act(() => attention.test(row.id), 'push.queued')}>{t('push.test')}</Button>
          <Button className="min-h-11 whitespace-normal" disabled={busy} onClick={() => void act(() => attention.remove(row.id))}>{t('push.remove')}</Button></div>
      </div>)}
      {settings && <form className="space-y-4 border-t border-line pt-4" onSubmit={e => { e.preventDefault(); void act(() => attention.save(settings.options)); }}>
        {!settings.can_edit && <p className="text-sm">{t('push.owner')}</p>}
        <fieldset disabled={!settings.can_edit || busy} className="min-w-0 space-y-4">
          <label className="block space-y-1 text-sm">{t('away.minutes')}<input className="block min-h-11 w-full rounded-field border border-line bg-surface p-2" type="number" min={15} max={1440} required value={settings.options.away_minutes} onChange={e => setSettings({ ...settings, options: { ...settings.options, away_minutes: Number(e.target.value) } })} /></label>
          <p className="text-xs text-muted">{t('away.help')}</p>
          {pushKinds.map(kind => <Switch className="min-h-11" key={kind} label={t(kindKey(kind))} checked={!!settings.options[kind]} onChange={e => setSettings({ ...settings, options: { ...settings.options, [kind]: e.target.checked } })} />)}
          <Switch className="min-h-11" label={t('push.bypass')} checked={settings.options.urgent_bypass} onChange={e => setSettings({ ...settings, options: { ...settings.options, urgent_bypass: e.target.checked } })} />
          <label className="block space-y-1 text-sm">{t('push.contact')}<input className="block min-h-11 w-full rounded-field border border-line bg-surface p-2" maxLength={254} required value={settings.options.vapid_subject} onChange={e => setSettings({ ...settings, options: { ...settings.options, vapid_subject: e.target.value } })} /></label>
          <Button className="min-h-11 whitespace-normal" type="submit">{t('push.save')}</Button>
        </fieldset>
      </form>}
    </div>
  </SettingsCard>;
}
