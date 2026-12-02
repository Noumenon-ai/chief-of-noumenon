import { useMemo } from 'react';

import { createApi, type Api } from './api';
import { useAuth } from './auth-context';
import { useDemo } from './demo-context';

/** The API for the paired server, the demo's stand-in while the demo is on, or null while this phone has neither. */
export function useApi(): Api | null {
  const { state, revoked } = useAuth();
  const { client } = useDemo();
  const server = state.status === 'paired' ? state.server : null;
  const token = state.status === 'paired' ? state.token : null;
  const paired = useMemo(() => (server && token ? createApi({ server, token }, { onRevoked: revoked }) : null), [server, token, revoked]);
  // A paired phone always talks to its server; the demo only exists without one.
  return paired ?? client?.api ?? null;
}
