import { useMemo } from 'react';

import { useAuth } from './auth-context';
import type { Follow } from './demo-api';
import { useDemo } from './demo-context';
import { followThread } from './sse';

/** Follows a conversation's events: the paired server's stream, the demo's own while the demo is on, or null when there is neither. */
export function useFollow(): Follow | null {
  const { state, revoked } = useAuth();
  const { client } = useDemo();
  const server = state.status === 'paired' ? state.server : null;
  const token = state.status === 'paired' ? state.token : null;
  return useMemo<Follow | null>(() => {
    if (server && token) return (options) => followThread({ session: { server, token }, ...options, onRevoked: revoked });
    return client ? client.follow : null;
  }, [server, token, revoked, client]);
}
