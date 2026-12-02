// The one thing the demo keeps: that it is on, so opening the app again returns to it. Its own entry in the
// secure store; it never reads, changes or removes the paired server's entry (lib/credentials.ts).

import * as SecureStore from 'expo-secure-store';

export const DEMO_FLAG_KEY = 'demo_mode';

export async function loadDemoFlag(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(DEMO_FLAG_KEY)) === 'on';
  } catch {
    return false;
  }
}

export async function saveDemoFlag(): Promise<void> {
  try {
    await SecureStore.setItemAsync(DEMO_FLAG_KEY, 'on');
  } catch {
    // The demo still works for this run; it only will not be there after a restart.
  }
}

export async function clearDemoFlag(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(DEMO_FLAG_KEY);
  } catch {
    // Nothing to remove, or the store is unavailable: either way the demo is off for this run.
  }
}
