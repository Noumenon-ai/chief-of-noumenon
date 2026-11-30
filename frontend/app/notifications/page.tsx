"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AuthGate } from '@/components/AuthGate';
import { AttentionItems } from '@/components/chat/AwaySummary';
import { attention, type AwaySummary } from '@/lib/attention';
import { useT } from '@/lib/use-i18n';
import { Button } from '@/components/ui/Button';

function Notifications() {
  const t = useT();
  const [data, setData] = useState<AwaySummary | null>(null), [error, setError] = useState(false), [tick, setTick] = useState(0);
  const [window, setWindow] = useState<{ since: string; until: string } | null>(null), [offset, setOffset] = useState(0);
  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        let range = window;
        if (!range) {
          const away = await attention.away(true);
          range = { since: away.since || new Date(Date.now() - 86400000).toISOString(), until: away.until || new Date().toISOString() };
          if (alive) setWindow(range);
        }
        const result = await attention.events(range.since, range.until, offset);
        if (alive) { setData(result); setError(false); }
      } catch { if (alive) setError(true); }
    }
    void load(); return () => { alive = false; };
  }, [window, offset, tick]);
  return <main className="mx-auto max-w-3xl space-y-4 p-4">
    <Link href="/chat/" className="inline-flex min-h-11 items-center underline">{t('computer.chat')}</Link>
    <h1 className="text-title font-semibold">{t('away.notifications')}</h1>
    <Link href="/settings/notifications/" className="inline-flex min-h-11 items-center underline">{t('push.title')}</Link>
    <h2 className="font-semibold">{t('away.title')}</h2>
    {error ? <div role="alert">{t('away.error')} <Button className="min-h-11" onClick={() => setTick(n => n + 1)}>{t('away.retry')}</Button></div>
      : !data ? <p role="status">{t('away.loading')}</p>
      : data.total === 0 ? <p>{t('away.empty')}</p> : <><p>{t('away.count', { count: data.total })}</p><AttentionItems summary={data} /></>}
    <div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={offset === 0} onClick={() => setOffset(n => n - 50)}>{t('away.previous')}</Button>
      <Button className="min-h-11" disabled={!data?.more} onClick={() => setOffset(n => n + 50)}>{t('away.next')}</Button></div>
  </main>;
}
export default function Page() { return <AuthGate><Notifications /></AuthGate>; }
