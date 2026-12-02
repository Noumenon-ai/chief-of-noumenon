import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from './auth-context';
import { createDemoClient, type DemoClient } from './demo-api';
import type { DemoLanguage } from './demo-content';
import { clearDemoFlag, loadDemoFlag, saveDemoFlag } from './demo-flag';
import { deviceLanguage } from './language';

// Demo mode (docs/MOBILE.md): sample content for a person with no server, labelled on every screen. It is only
// ever on while this phone is not paired. A paired phone opens the real app, and pairing ends the demo.

type DemoValue = {
  /** True while the app shows the demo. */
  on: boolean;
  /** False until the saved choice has been read. */
  ready: boolean;
  /** The language of the demo's own words and sample content. */
  language: DemoLanguage;
  /** The stand-in for a paired server while the demo is on, else null. */
  client: DemoClient | null;
  enter: () => void;
  exit: () => void;
};

// Without a provider the demo is off, so a screen drawn on its own behaves as in the real app.
const OFF: DemoValue = { on: false, ready: true, language: 'en', client: null, enter: () => undefined, exit: () => undefined };

const DemoContext = createContext<DemoValue>(OFF);

export function useDemo(): DemoValue {
  return useContext(DemoContext);
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  // null: the saved choice is not read yet.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [language] = useState(deviceLanguage);
  // Counts the times a pairing ended the demo, so the saved choice is removed each time.
  const [ended, setEnded] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void loadDemoFlag().then((saved) => {
      if (!cancelled) setChosen((current) => current ?? saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A paired phone is never in the demo: the choice is forgotten the moment a pairing exists.
  if (state.status === 'paired' && chosen) {
    setChosen(false);
    setEnded((count) => count + 1);
  }
  useEffect(() => {
    if (ended) void clearDemoFlag();
  }, [ended]);

  const on = chosen === true && state.status === 'unpaired';

  // Made anew each time the demo is entered, so it always starts from the sample content.
  const client = useMemo(() => (on ? createDemoClient({ language }) : null), [on, language]);
  useEffect(() => () => client?.dispose(), [client]);

  const enter = useCallback(() => {
    setChosen(true);
    void saveDemoFlag();
  }, []);

  const exit = useCallback(() => {
    setChosen(false);
    void clearDemoFlag();
  }, []);

  const value = useMemo(() => ({ on, ready: chosen !== null, language, client, enter, exit }), [on, chosen, language, client, enter, exit]);
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
