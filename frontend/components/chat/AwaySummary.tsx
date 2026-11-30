"use client";
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { attention, kindKey, type AwaySummary as Summary } from '@/lib/attention';
import { useT } from '@/lib/use-i18n';
import { useSession } from '@/components/AuthGate';
import { Button } from '@/components/ui/Button';

export function AttentionItems({ summary }: { summary: Summary }) {
  const t = useT();
  return <ul className="space-y-2">
    {(summary.items ?? []).map((item, index) => <li key={item.key} className="min-w-0">
      {(index === 0 || summary.items[index - 1].kind !== item.kind) && <h3 className="text-xs font-semibold text-muted">{t(kindKey(item.kind))} {summary.counts?.[item.kind] !== undefined && `(${summary.counts[item.kind]})`}</h3>}
      <Link href={item.url} className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 rounded-field text-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus">
        {item.needs_owner && <strong className="text-warning">{t('away.need')}</strong>}
        <span className="min-w-0 break-words">{item.bot || t('away.bot')} · {item.title || (t(`away.status.${item.status}`) === `away.status.${item.status}` ? t(kindKey(item.kind)) : t(`away.status.${item.status}`))}</span>
        <time className="text-xs text-muted" dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
      </Link>
    </li>)}
  </ul>;
}

export function AwaySummary({ history = false }: { history?: boolean }) {
  const t = useT(), { session } = useSession();
  const [summary, setSummary] = useState<Summary | null>(null), [error, setError] = useState(false), [busy, setBusy] = useState(false);
  const requestId = useRef(0);
  const invalidate = useCallback(() => { requestId.current++; }, []);
  const enabled = session?.kind === 'browser' || session?.kind === 'device';
  const load = useCallback(() => {
    if (!enabled) return;
    const current = ++requestId.current;
    void attention.away(history).then(data => {
      if (current !== requestId.current) return;
      // A response of another shape (older server, proxy page) shows the error state instead of breaking the page.
      if (data && Array.isArray(data.items) && typeof data.total === 'number') { setSummary(data); setError(false); } else setError(true);
    }, () => { if (current === requestId.current) setError(true); });
  }, [history, enabled]);
  useEffect(() => {
    load(); window.addEventListener('chief:activity', load);
    return () => { invalidate(); window.removeEventListener('chief:activity', load); };
  }, [load, invalidate]);
  if (!enabled || (!error && summary?.total === 0 && !history)) return null;
  return <section aria-label={t('away.title')} data-testid="away-summary" className="m-3 max-h-[40vh] shrink-0 space-y-3 overflow-y-auto rounded-card border border-line bg-raised p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{t('away.title')}{summary && ` · ${t('away.count', { count: summary.total })}`}</h2>
      {!history && summary && <Button className="min-h-11" disabled={busy} onClick={async () => {
        setBusy(true); try { await attention.dismiss(); invalidate(); setSummary({ items: [], total: 0, more: 0 }); document.getElementById('conversation')?.focus(); } catch { setError(true); } finally { setBusy(false); }
      }}>{t('away.dismiss')}</Button>}
    </div>
    {error ? <div role="alert">{t('away.error')} <Button className="min-h-11" onClick={load}>{t('away.retry')}</Button></div>
      : summary === null ? <p role="status">{t('away.loading')}</p>
      : summary.total === 0 ? <p>{t('away.empty')}</p> : <AttentionItems summary={summary} />}
    <Link className="inline-flex min-h-11 items-center text-sm underline" href="/notifications/">{summary?.more ? t('away.more', { count: summary.more }) : t('away.all')}</Link>
  </section>;
}
