import { act, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import * as Camera from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { Alert, StyleSheet } from 'react-native';

import { DEMO_CONTENT } from '@/lib/demo-content';
import { demoText } from '@/lib/demo-messages';
import { contrast, dark, light, touch } from '@/lib/theme';

// The whole app, routes and all, started the way a phone starts it. Only the device's own parts are stood in for:
// the secure store, the fonts, the pickers and the camera.

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  deleteItemAsync: jest.fn(async (key: string) => void mockStore.delete(key)),
}));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: jest.fn(() => [null, jest.fn()]) }));

let mockLanguage = 'en';
jest.mock('@/lib/language', () => ({ deviceLanguage: () => mockLanguage }));

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const REPLY = 'This is the demo, so nothing was sent to a bot. Pair the app with your own Chief server to talk to your real bots.';
const BAR = 'Demo: sample content. Nothing is sent or saved.';
const CREDENTIAL = JSON.stringify({ server: 'https://dots.example.com', token: 'ods_real', label: 'My phone', scopes: ['chat', 'manage'] });

// Any way out to a network fails the test that used it.
const network = {
  fetch: jest.fn((..._args: unknown[]): never => {
    throw new Error('the demo called fetch');
  }),
  XMLHttpRequest: jest.fn((): never => {
    throw new Error('the demo made an XMLHttpRequest');
  }),
  WebSocket: jest.fn((): never => {
    throw new Error('the demo opened a WebSocket');
  }),
  EventSource: jest.fn((): never => {
    throw new Error('the demo opened an EventSource');
  }),
};
const globals = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};
const expectNoNetwork = () => {
  for (const stand of Object.values(network)) expect(stand).not.toHaveBeenCalled();
};

type Json = { type: string; props: Record<string, unknown>; children: (Json | string)[] | null };

/** Every element of the drawn tree that passes the test, below `node`. */
function findAll(node: Json | Json[] | string | null, test: (node: Json) => boolean, found: Json[] = []): Json[] {
  if (!node || typeof node === 'string') return found;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, test, found);
    return found;
  }
  if (test(node)) found.push(node);
  for (const child of node.children ?? []) findAll(child, test, found);
  return found;
}

const isBar = (node: Json) => node.props.testID === 'demo-bar';
/** The screens the stack has drawn, each with how many demo labels it carries. */
const barsPerScreen = () => findAll(screen.toJSON() as Json, (node) => node.type === 'RNSScreen').map((drawn) => findAll(drawn, isBar).length);

async function open(initialUrl?: string) {
  // The router's test renderer runs on Jest's fake clock; every lookup that waits moves that clock on.
  return renderRouter('src/app', initialUrl ? { initialUrl } : undefined);
}

/** Presses Allow or Deny. The demo confirms the answer a moment later, so the clock is moved on while the press is in flight. */
async function answer(name: 'Allow' | 'Deny') {
  const button = await screen.findByRole('button', { name });
  await act(async () => {
    const pressed = fireEvent.press(button);
    await jest.advanceTimersByTimeAsync(500);
    await pressed;
  });
}

async function openDemo() {
  const app = await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Try the demo' }));
  await screen.findByText('Reply about Thursday');
  return app;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  mockLanguage = 'en';
  for (const [name, stand] of Object.entries(network)) {
    saved[name] = globals[name];
    globals[name] = stand;
  }
});

afterEach(() => {
  for (const name of Object.keys(network)) globals[name] = saved[name];
});

describe('the way into the demo', () => {
  it('is a second choice under the pairing controls, with one line saying what it is', async () => {
    await open();
    const button = await screen.findByRole('button', { name: 'Try the demo' });
    expect(screen.getByText('See how it works with sample content. Nothing is sent anywhere.')).toBeTruthy();
    // Pairing stays the main action: the demo button is outlined, the pairing ones are filled.
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ borderWidth: 1, minHeight: touch.min + 4 });
    expect(StyleSheet.flatten(button.props.style).backgroundColor).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByRole('button', { name: 'Scan QR code' }).props.style)).toMatchObject({ backgroundColor: light.accent });
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
    // No label and nothing kept until the person chooses the demo.
    expect(screen.queryByTestId('demo-bar')).toBeNull();
    expect(mockStore.size).toBe(0);
    expectNoNetwork();
  });

  it('enters, keeps one flag, and leaves by Exit demo back to the pairing screen', async () => {
    const app = await openDemo();
    expect(app.getPathname()).toBe('/');
    expect([...mockStore.entries()]).toEqual([['demo_mode', 'on']]);
    expect(screen.getByText(BAR)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try the demo' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Exit demo' }));
    expect(await screen.findByRole('header', { name: 'Connect to your server' })).toBeTruthy();
    expect(screen.queryByTestId('demo-bar')).toBeNull();
    expect(screen.queryByText('Reply about Thursday')).toBeNull();
    expect(mockStore.size).toBe(0);
    expectNoNetwork();
  });

  it('opens straight into the demo the next time, and the paired server entry was never written or removed', async () => {
    const first = await openDemo();
    await first.unmount();
    await open();
    expect(await screen.findByText('Reply about Thursday')).toBeTruthy();
    expect(screen.getByText(BAR)).toBeTruthy();
    // The app looks for a pairing when it starts, as it always has. The demo adds no read of it, and no write.
    expect(store.getItemAsync.mock.calls.filter(([key]) => key === 'paired_server')).toHaveLength(2);
    expect(store.setItemAsync.mock.calls.map(([key]) => key)).toEqual(['demo_mode']);
    expect(store.deleteItemAsync).not.toHaveBeenCalled();
    expectNoNetwork();
  });
});

describe('the demo, walked from end to end with every network exit closed', () => {
  it('shows the list, a conversation, an answer, a stop, the request, a new conversation, the bots and settings', async () => {
    const app = await openDemo();

    // The list: three sample conversations, named by their sample bots.
    expect(screen.getByText('Plan for the week')).toBeTruthy();
    expect(screen.getByText('Who is on the team')).toBeTruthy();
    expect(screen.getByText(/^Inbox · /)).toBeTruthy();
    expect(screen.getAllByText(/^Chief · /)).toHaveLength(2);

    // The conversation: an exchange, a one-line tool receipt, Hebrew both ways, and the request above the composer.
    await fireEvent.press(screen.getByText('Reply about Thursday'));
    expect(await screen.findByText('Is there anything new in my mail?')).toBeTruthy();
    expect(app.getPathname()).toBe('/thread/3');
    expect(screen.getByText('✓ Read 3 new messages')).toBeTruthy();
    expect(screen.getByText(/One needs an answer/)).toBeTruthy();
    expect(screen.getByText('תענה לו בבקשה שיום חמישי מתאים לי.')).toBeTruthy();
    expect(screen.getByText(/ניסחתי תשובה קצרה/)).toBeTruthy();
    expect(screen.getByLabelText('Approval needed')).toBeTruthy();
    expect(screen.getAllByText('Inbox wants to send a reply').length).toBeGreaterThan(0);
    expect(screen.getByText('Waiting for your approval')).toBeTruthy();
    expect(screen.getByText('Thursday at 10:00 works for me. See you then.')).toBeTruthy();
    expect(screen.queryByText(/Connecting|Reconnecting/)).toBeNull();

    // Allow: the card goes and the usual receipt line takes its place.
    await answer('Allow');
    expect(await screen.findByText('You allowed')).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Approval needed')).toBeNull());
    expect(screen.getByText(DEMO_CONTENT.en.allowed)).toBeTruthy();
    expect(screen.queryByText(/Waiting for your server/)).toBeNull();

    // A message: shown, then answered a piece at a time, with Stop offered while it runs.
    await fireEvent.changeText(screen.getByLabelText('Message'), 'Can you hear me?');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Can you hear me?')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();
    const typing = await screen.findByText(/^This is the demo/);
    expect(String(typing.props.children).length).toBeLessThan(REPLY.length);
    expect(await screen.findByText(REPLY, {}, { timeout: 8000 })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Send' })).toBeTruthy();

    // Attaching says it is not part of the demo, and no picker or camera opens.
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await fireEvent.press(screen.getByRole('button', { name: 'Attach' }));
    const choices = alert.mock.calls[0][2] ?? [];
    for (const choice of choices.filter((entry) => entry.text === 'Photo' || entry.text === 'File')) {
      await act(async () => choice.onPress?.());
      expect(await screen.findByText(demoText('demo.attach'))).toBeTruthy();
    }
    expect(choices.map((entry) => entry.text)).toEqual(['Photo', 'File', 'Cancel']);
    alert.mockRestore();

    // Files are not part of it either.
    await testRouter.push('/files/3');
    expect(await screen.findByText(demoText('demo.notAvailable'))).toBeTruthy();
    await testRouter.back();
    await testRouter.back('/');

    // A new conversation: choose a sample bot, say something, get the same reply.
    await fireEvent.press(screen.getByRole('button', { name: 'New conversation' }));
    await waitFor(() => expect(app.getPathname()).toBe('/new'));
    await fireEvent.press(await screen.findByText('Drafts replies'));
    await waitFor(() => expect(app.getPathname()).toBe('/thread/4'));
    expect(await screen.findByText('Say something to start.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Message'), 'Hello Inbox');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Hello Inbox')).toBeTruthy();

    // Stop: the answer ends where it was.
    await screen.findByText(/^This is the demo/);
    await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByText('Stopped.')).toBeTruthy();
    expect(screen.getByText('(stopped before it finished)')).toBeTruthy();
    expect(screen.queryByText(REPLY)).toBeNull();

    // The next message gets the whole reply.
    await fireEvent.changeText(screen.getByLabelText('Message'), 'Once more');
    await fireEvent.press(await screen.findByRole('button', { name: 'Send' }));
    expect(await screen.findByText(REPLY, {}, { timeout: 8000 })).toBeTruthy();
    await testRouter.back('/');
    expect(await screen.findByText('Hello Inbox')).toBeTruthy();

    // Settings: what the demo is and the ways out; no server, device or sign-out.
    await testRouter.push('/settings');
    expect(await screen.findByRole('header', { name: 'This is the demo' })).toBeTruthy();
    expect(screen.getByText(/sample content that lives only inside this app/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pair with your server' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Exit demo' }).length).toBeGreaterThan(1);
    for (const gone of ['Server address', 'Device name', 'Access', 'Sign out and forget this server']) expect(screen.queryByText(gone)).toBeNull();

    // The bots: listed, read-only, with the reason.
    await fireEvent.press(screen.getByText('Sample bots, read-only'));
    await waitFor(() => expect(app.getPathname()).toBe('/agents'));
    expect(await screen.findByRole('button', { name: 'Edit Chief' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Inbox' })).toBeTruthy();
    expect(screen.getByText('Leads the team')).toBeTruthy();
    expect(screen.getByText(demoText('demo.readOnly'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add bot' })).toBeNull();
    expect(screen.queryByText(/not paired to manage agents/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Edit Inbox' }));
    await waitFor(() => expect(app.getPathname()).toBe('/agents/2'));
    expect(await screen.findByDisplayValue('Read new mail and draft short replies. Always ask before sending.')).toBeTruthy();
    expect(screen.getAllByText(demoText('demo.readOnly')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await testRouter.back('/agents');
    await testRouter.back('/settings');

    // Notifications: none, said plainly.
    await testRouter.push('/notifications');
    expect(await screen.findByText(demoText('demo.notifications'))).toBeTruthy();
    expect(screen.queryByText(/install the website/)).toBeNull();

    // Every screen the stack has drawn carries exactly one label.
    const bars = barsPerScreen();
    expect(bars.length).toBeGreaterThan(1);
    expect(bars.every((count) => count === 1)).toBe(true);

    // Nothing went out, nothing was kept but the flag, and no picker or camera was opened.
    expectNoNetwork();
    expect([...mockStore.entries()]).toEqual([['demo_mode', 'on']]);
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(DocumentPicker.getDocumentAsync).not.toHaveBeenCalled();
    expect(Camera.useCameraPermissions).not.toHaveBeenCalled();
    expect(store.getItemAsync.mock.calls.filter(([key]) => key === 'paired_server')).toHaveLength(1);
  }, 60_000);

  it('resolves the request on Deny too', async () => {
    await openDemo();
    await fireEvent.press(screen.getByText('Reply about Thursday'));
    await answer('Deny');
    expect(await screen.findByText('You denied')).toBeTruthy();
    expect(screen.queryByText(/Waiting for your server/)).toBeNull();
    expect(screen.getByText(DEMO_CONTENT.en.denied)).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Approval needed')).toBeNull());
    expectNoNetwork();
  });

  it('leaves by Pair with your server, and the pairing screen shows no sample content', async () => {
    const app = await openDemo();
    await testRouter.push('/settings');
    await fireEvent.press(await screen.findByRole('button', { name: 'Pair with your server' }));
    expect(await screen.findByRole('header', { name: 'Connect to your server' })).toBeTruthy();
    expect(app.getPathname()).toBe('/pair');
    expect(screen.queryByTestId('demo-bar')).toBeNull();
    expect(screen.queryByText('This is the demo')).toBeNull();
    expect(mockStore.size).toBe(0);
    expectNoNetwork();
  });

  it.each(['/', '/search', '/rooms', '/roles', '/thread/3', '/thread/999', '/files/3', '/notifications', '/settings', '/agents', '/agents/1', '/agents/new'])(
    'labels %s, with nothing sent',
    async (url) => {
      mockStore.set('demo_mode', 'on');
      const app = await open(url);
      await waitFor(() => expect(screen.getAllByTestId('demo-bar').length).toBeGreaterThan(0));
      expect(app.getPathname()).toBe(url);
      const bars = barsPerScreen();
      expect(bars.every((count) => count === 1)).toBe(true);
      // Give the screen time to ask for whatever it asks for.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
      expectNoNetwork();
    },
  );

  it('searches the sample conversations without a server', async () => {
    mockStore.set('demo_mode', 'on');
    await open('/search');
    await fireEvent.changeText(await screen.findByLabelText('Search conversations'), 'newsletters');
    expect(await screen.findByText('Reply about Thursday', {}, { timeout: 3000 })).toBeTruthy();
    expectNoNetwork();
  });
});

describe('the label', () => {
  it('is announced, has a full-size place to tap, scales with the text size and reads well in both looks', async () => {
    await openDemo();
    const label = screen.getByText(BAR);
    expect(label.props.accessibilityRole).toBe('text');
    expect(label.props.allowFontScaling).not.toBe(false);
    expect(label.props.maxFontSizeMultiplier).toBeUndefined();
    const exit = screen.getByRole('button', { name: 'Exit demo' });
    expect(exit.props.accessibilityHint).toBe(demoText('demo.exitHint'));
    const shape = StyleSheet.flatten(exit.props.style);
    const slop = Number(exit.props.hitSlop);
    expect(Number(shape.minHeight) + 2 * slop).toBeGreaterThanOrEqual(touch.min);
    expect(Number(shape.minWidth)).toBeGreaterThanOrEqual(touch.min);
    const bar = StyleSheet.flatten(screen.getByTestId('demo-bar').props.style);
    expect(Number(bar.minHeight)).toBeGreaterThanOrEqual(touch.min);
    expect(bar.backgroundColor).toBe(light.accent);
    expect(StyleSheet.flatten(label.props.style).color).toBe(light.onAccent);
    for (const palette of [light, dark]) expect(contrast(palette.onAccent, palette.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('is in Hebrew and laid out right to left on a Hebrew phone', async () => {
    mockLanguage = 'he';
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: demoText('demo.try', 'he') }));
    expect(await screen.findByText(DEMO_CONTENT.he.conversations[0].title)).toBeTruthy();
    expect(screen.getByText(demoText('demo.bar', 'he'))).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('demo-bar').props.style)).toMatchObject({ direction: 'rtl' });
    expect(StyleSheet.flatten(screen.getByText(demoText('demo.bar', 'he')).props.style)).toMatchObject({ writingDirection: 'rtl' });
    expect(screen.getByRole('button', { name: demoText('demo.exit', 'he') })).toBeTruthy();
    expectNoNetwork();
  });
});

describe('the real app', () => {
  it('opens as before on a paired phone: no label, no sample content, no way into the demo, even with the flag left on', async () => {
    mockStore.set('paired_server', CREDENTIAL);
    mockStore.set('demo_mode', 'on');
    // A paired phone does talk to its server; here the server is simply out of reach.
    const fetched = jest.fn(async (..._args: unknown[]) => {
      throw new TypeError('Network request failed');
    });
    globals.fetch = fetched;
    const app = await open();
    expect(await screen.findByText(/Could not reach your server/)).toBeTruthy();
    expect(app.getPathname()).toBe('/');
    expect(screen.queryByTestId('demo-bar')).toBeNull();
    expect(screen.queryByText(BAR)).toBeNull();
    expect(screen.queryByText('Reply about Thursday')).toBeNull();
    expect(screen.queryByText('Try the demo')).toBeNull();
    // Every request went to the paired server.
    expect(fetched.mock.calls.length).toBeGreaterThan(0);
    for (const [url] of fetched.mock.calls) expect(String(url)).toMatch(/^https:\/\/dots\.example\.com\/api\/v1\//);

    await testRouter.push('/settings');
    expect(await screen.findByText('Server address')).toBeTruthy();
    expect(screen.getByText('dots.example.com')).toBeTruthy();
    expect(screen.getByText('Sign out and forget this server')).toBeTruthy();
    expect(screen.queryByText('This is the demo')).toBeNull();
    expect(barsPerScreen().every((count) => count === 0)).toBe(true);

    // The pairing is untouched and the stray flag is gone.
    await waitFor(() => expect(mockStore.has('demo_mode')).toBe(false));
    expect(mockStore.get('paired_server')).toBe(CREDENTIAL);
  });
});
