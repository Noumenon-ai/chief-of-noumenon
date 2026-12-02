import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import type { ReactNode } from 'react';

import { DemoProvider, useDemo } from '@/lib/demo-context';
import { useApi } from '@/lib/use-api';
import { useFollow } from '@/lib/use-follow';
import { useThread } from '@/lib/use-thread';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  deleteItemAsync: jest.fn(async (key: string) => void mockStore.delete(key)),
}));

const mockRevoked = jest.fn();
let mockState: unknown = { status: 'unpaired' };
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ state: mockState, revoked: mockRevoked }) }));

const mockFollowThread = jest.fn(async (_options: unknown) => undefined);
jest.mock('@/lib/sse', () => ({ followThread: (options: unknown) => mockFollowThread(options) }));

let mockLanguage = 'en';
jest.mock('@/lib/language', () => ({ deviceLanguage: () => mockLanguage }));

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const CREDENTIAL = JSON.stringify({ server: 'https://dots.example.com', token: 'ods_real', label: 'My phone', scopes: ['chat'] });
const PAIRED = { status: 'paired', server: 'https://dots.example.com', token: 'ods_real', label: 'My phone', scopes: ['chat'] };

const wrapper = ({ children }: { children: ReactNode }) => <DemoProvider>{children}</DemoProvider>;
const useAll = () => ({ demo: useDemo(), api: useApi(), follow: useFollow() });

/** Every key the secure store was asked about, by any call. */
const keysTouched = () => [...store.getItemAsync.mock.calls, ...store.setItemAsync.mock.calls, ...store.deleteItemAsync.mock.calls].map((call) => call[0]);

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  mockState = { status: 'unpaired' };
  mockLanguage = 'en';
});

describe('demo mode', () => {
  it('is off without a provider, so a screen drawn alone is the real app', async () => {
    const { result } = await renderHook(() => useDemo());
    expect(result.current).toMatchObject({ on: false, ready: true, client: null });
    result.current.enter();
    result.current.exit();
    expect(keysTouched()).toEqual([]);
  });

  it('is off until the person enters it, then on, and off again on exit', async () => {
    const { result } = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(result.current.demo.ready).toBe(true));
    expect(result.current.demo.on).toBe(false);
    expect(result.current.api).toBeNull();
    expect(result.current.follow).toBeNull();

    await act(async () => result.current.demo.enter());
    expect(result.current.demo.on).toBe(true);
    expect(mockStore.get('demo_mode')).toBe('on');
    expect(await result.current.api?.listThreads()).toHaveLength(3);
    expect(result.current.follow).toBe(result.current.demo.client?.follow);

    await act(async () => result.current.demo.exit());
    expect(result.current.demo.on).toBe(false);
    expect(mockStore.has('demo_mode')).toBe(false);
    expect(result.current.api).toBeNull();
    expect(result.current.follow).toBeNull();
  });

  it('returns to the demo when the app is opened again, with the sample content as new', async () => {
    const first = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(first.result.current.demo.ready).toBe(true));
    await act(async () => first.result.current.demo.enter());
    await first.result.current.api?.createThread();
    expect(await first.result.current.api?.listThreads()).toHaveLength(4);
    await first.unmount();

    const second = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(second.result.current.demo.on).toBe(true));
    // Only the flag was kept: the conversation started last time is gone.
    expect(await second.result.current.api?.listThreads()).toHaveLength(3);
    expect([...mockStore.keys()]).toEqual(['demo_mode']);
  });

  it('starts over each time it is entered', async () => {
    const { result } = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(result.current.demo.ready).toBe(true));
    await act(async () => result.current.demo.enter());
    await result.current.api?.createThread();
    await act(async () => result.current.demo.exit());
    await act(async () => result.current.demo.enter());
    expect(await result.current.api?.listThreads()).toHaveLength(3);
  });

  it('never reads, changes or removes the paired server entry', async () => {
    mockStore.set('paired_server', CREDENTIAL);
    const { result, unmount } = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(result.current.demo.ready).toBe(true));
    await act(async () => result.current.demo.enter());
    await result.current.api?.listThreads();
    await act(async () => result.current.demo.exit());
    await act(async () => result.current.demo.enter());
    await unmount();
    expect(new Set(keysTouched())).toEqual(new Set(['demo_mode']));
    expect(mockStore.get('paired_server')).toBe(CREDENTIAL);
  });

  it('opens the real app on a paired phone even if the flag was left on, and forgets the flag', async () => {
    mockStore.set('demo_mode', 'on');
    mockStore.set('paired_server', CREDENTIAL);
    mockState = PAIRED;
    const { result } = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(mockStore.has('demo_mode')).toBe(false));
    expect(result.current.demo).toMatchObject({ on: false, client: null });
    expect(result.current.api?.session).toEqual({ server: 'https://dots.example.com', token: 'ods_real' });
    expect(mockStore.get('paired_server')).toBe(CREDENTIAL);
    expect(store.setItemAsync).not.toHaveBeenCalled();
  });

  it('ends the moment the phone is paired, and the real server replaces the sample content', async () => {
    const { result, rerender } = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(result.current.demo.ready).toBe(true));
    await act(async () => result.current.demo.enter());
    const sample = result.current.api;
    expect(sample?.session).toEqual({ server: '', token: '' });

    mockState = PAIRED;
    await rerender({});
    await waitFor(() => expect(mockStore.has('demo_mode')).toBe(false));
    expect(result.current.demo).toMatchObject({ on: false, client: null });
    expect(result.current.api).not.toBe(sample);
    expect(result.current.api?.session).toEqual({ server: 'https://dots.example.com', token: 'ods_real' });

    // Signing out later goes to the pairing screen, not back into the demo.
    mockState = { status: 'unpaired' };
    await rerender({});
    expect(result.current.demo.on).toBe(false);
    expect(result.current.api).toBeNull();
  });

  it('uses the phone language for its words', async () => {
    mockLanguage = 'he';
    const { result } = await renderHook(useAll, { wrapper });
    await waitFor(() => expect(result.current.demo.ready).toBe(true));
    expect(result.current.demo.language).toBe('he');
  });
});

describe('the real app with the demo off', () => {
  it('follows the paired server exactly as before: its address, its token, and the way to be signed out', async () => {
    mockState = PAIRED;
    await renderHook(() => useThread(7), { wrapper });
    await waitFor(() => expect(mockFollowThread).toHaveBeenCalledTimes(1));
    const options = mockFollowThread.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(options).sort()).toEqual(['after', 'onConnection', 'onEvents', 'onRevoked', 'session', 'signal', 'threadId']);
    expect(options).toMatchObject({ session: { server: 'https://dots.example.com', token: 'ods_real' }, threadId: 7, after: 0, onRevoked: mockRevoked });
    expect((options.signal as AbortSignal).aborted).toBe(false);
  });

  it('follows nothing while the phone is neither paired nor in the demo', async () => {
    const { result } = await renderHook(() => useThread(7), { wrapper });
    await waitFor(() => expect(store.getItemAsync).toHaveBeenCalled());
    expect(mockFollowThread).not.toHaveBeenCalled();
    expect(result.current.loaded).toBe(false);
  });

  it('never asks the server anything for the demo: the demo follows its own events', async () => {
    const { result } = await renderHook(() => ({ demo: useDemo(), thread: useThread(3) }), { wrapper });
    await waitFor(() => expect(result.current.demo.ready).toBe(true));
    await act(async () => result.current.demo.enter());
    await waitFor(() => expect(result.current.thread.loaded).toBe(true));
    expect(result.current.thread.transcript.items.length).toBeGreaterThan(3);
    expect(mockFollowThread).not.toHaveBeenCalled();
  });
});
