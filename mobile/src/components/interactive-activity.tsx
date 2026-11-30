import { notifyActivity } from "@/lib/attention";
import { useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import { useApi } from '@/lib/use-api';

/** Trusted foreground touches, never network polling or an idle timer. */
export function InteractiveActivity({ children }: { children: ReactNode }) {
  const api = useApi(), last = useRef(0);
  return <View style={{ flex: 1 }} onTouchStart={() => {
    if (!api || Date.now() - last.current < 30000) return;
    last.current = Date.now();
    void api.recordActivity().then(notifyActivity).catch(() => { last.current = 0; });
  }}>{children}</View>;
}
