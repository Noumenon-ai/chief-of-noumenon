"use client";
import { useEffect } from 'react';
import { attention } from '@/lib/attention';

// Navigation/return, and trusted pointer/keyboard activity while visible. No
// interval, SSE, timers or polling calls can advance the server's activity time.
export function InteractiveActivity({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;
    let last = 0, busy = false, alive = true;
    const record = (event?: Event) => {
      if (document.visibilityState !== 'visible' || busy || (event && !event.isTrusted)) return;
      const now = Date.now();
      if (now - last < 30_000) return;
      busy = true;
      void attention.activity().then(() => {
        last = now;
        if (alive) window.dispatchEvent(new Event('chief:activity'));
      }).catch(() => {}).finally(() => { busy = false; });
    };
    record();
    for (const type of ['pointerdown', 'keydown', 'visibilitychange']) document.addEventListener(type, record, true);
    window.addEventListener('focus', record);
    return () => {
      alive = false;
      for (const type of ['pointerdown', 'keydown', 'visibilitychange']) document.removeEventListener(type, record, true);
      window.removeEventListener('focus', record);
    };
  }, [enabled]);
  return null;
}
