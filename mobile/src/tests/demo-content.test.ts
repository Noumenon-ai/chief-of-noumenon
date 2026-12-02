import { DEMO_CONTENT, type DemoContent } from '@/lib/demo-content';
import { demoMessages, demoText } from '@/lib/demo-messages';
import { deviceLanguage, languageOf } from '@/lib/language';

// `fs` and `path` run under Jest, but this TypeScript project has no Node types (only Jest's): describe what is used.
declare const __dirname: string;
const { readFileSync } = jest.requireActual<{ readFileSync(path: string, encoding: string): string }>('fs');
const { join } = jest.requireActual<{ join(...parts: string[]): string }>('path');

const HEBREW = /[֐-׿]/;

/** Every string in a value, with where it sits. */
function strings(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((entry, index) => strings(entry, `${path}[${index}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, entry]) => strings(entry, `${path}.${key}`));
  return [];
}

/** The same value with every string and number blanked, so two languages can be compared by shape alone. */
function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, key === 'type' || key === 'bot' ? entry : shape(entry)]));
  return typeof value;
}

// What must never appear in sample content.
const FORBIDDEN: [string, RegExp][] = [
  ['an email address', /[^\s@]+@[^\s@]+\.[^\s@]+/],
  ['a mention or handle', /@\w/],
  ['a link', /(https?:|ftp:|www\.|:\/\/)/i],
  ['a web address', /\b[a-z0-9-]+\.(com|org|net|io|ai|co|il|dev|app|me|info|example|local)\b/i],
  ['a phone number', /\+?\d[\d\s().-]{6,}\d/],
  ['a run of digits', /\d{5,}/],
  ['an IP address', /\b\d{1,3}(\.\d{1,3}){3}\b/],
  ['a key prefix', /\b(sk|pk|rk|ghp|gho|ods|xox[abp]|AKIA|AIza|eyJ)[-_A-Za-z0-9]{6,}/],
  ['a long unbroken token', /[A-Za-z0-9+/=_-]{24,}/],
  ['a secret word', /\b(password|passcode|token|secret|api[ _-]?key|bearer|credential)s?\b/i],
  ['a street address', /\b\d+\s+\w+\s+(street|st|avenue|ave|road|rd|boulevard|blvd)\b/i],
];

describe('the demo sample content', () => {
  const all: [string, string][] = [...strings(DEMO_CONTENT, 'content'), ...strings(demoMessages, 'messages')];

  it.each(FORBIDDEN)('contains nothing that looks like %s', (_name, pattern) => {
    const found = all.filter(([, value]) => pattern.test(value));
    expect(found).toEqual([]);
  });

  it('has no such string anywhere in the module source either', () => {
    for (const file of ['demo-content.ts', 'demo-messages.ts']) {
      const source = readFileSync(join(__dirname, '..', 'lib', file), 'utf8');
      for (const [name, pattern] of FORBIDDEN.filter(([name]) => ['an email address', 'a link', 'a phone number', 'an IP address', 'a key prefix'].includes(name))) {
        expect([file, name, pattern.test(source)]).toEqual([file, name, false]);
      }
    }
  });

  it('uses no emoji', () => {
    expect(all.filter(([, value]) => /\p{Extended_Pictographic}/u.test(value))).toEqual([]);
  });

  it('has every string in both languages, in the same places', () => {
    expect(shape(DEMO_CONTENT.he)).toEqual(shape(DEMO_CONTENT.en));
    expect(Object.keys(demoMessages.he).sort()).toEqual(Object.keys(demoMessages.en).sort());
    for (const [path, value] of all) expect([path, value.trim().length > 0]).toEqual([path, true]);
  });

  it('is really Hebrew in the Hebrew set, apart from names', () => {
    const names = new Set(['Chief', 'Inbox']);
    const hebrew = [...strings(DEMO_CONTENT.he), ...strings(demoMessages.he)].filter(([path, value]) => !names.has(value) && !/\.(type|bot)$/.test(path));
    expect(hebrew.filter(([, value]) => !HEBREW.test(value))).toEqual([]);
  });

  it('shows right-to-left text in the English set too: one Hebrew message and its reply', () => {
    const first = DEMO_CONTENT.en.conversations[0];
    const steps = first.turns.flat();
    expect(steps.filter((step) => step.type === 'user' && HEBREW.test(step.text))).toHaveLength(1);
    expect(steps.filter((step) => step.type === 'assistant' && HEBREW.test(step.text))).toHaveLength(1);
  });

  it.each(['en', 'he'] as const)('is the agreed set in %s: two bots, three conversations, one waiting request', (language) => {
    const content: DemoContent = DEMO_CONTENT[language];
    expect(Object.keys(content.bots)).toEqual(['chief', 'inbox']);
    expect(content.conversations).toHaveLength(3);
    const waiting = content.conversations.flatMap((conversation) => conversation.turns.flat()).filter((step) => step.type === 'approval');
    expect(waiting).toHaveLength(1);
    expect(content.conversations[0].turns.flat().some((step) => step.type === 'tool')).toBe(true);
    // Times are minutes before now, never a date that could go stale.
    for (const conversation of content.conversations) expect(conversation.minutesAgo).toBeGreaterThan(0);
  });

  it('says the agreed words', () => {
    expect(DEMO_CONTENT.en.reply).toBe('This is the demo, so nothing was sent to a bot. Pair the app with your own Chief server to talk to your real bots.');
    expect(DEMO_CONTENT.en.conversations[0].turns.flat().find((step) => step.type === 'approval')).toMatchObject({ summary: 'Inbox wants to send a reply' });
    expect(demoText('demo.try')).toBe('Try the demo');
    expect(demoText('demo.tryHelp')).toBe('See how it works with sample content. Nothing is sent anywhere.');
    expect(demoText('demo.bar')).toBe('Demo: sample content. Nothing is sent or saved.');
    expect(demoText('demo.exit')).toBe('Exit demo');
    expect(demoText('demo.pair')).toBe('Pair with your server');
    expect(demoText('demo.bar', 'he')).toMatch(HEBREW);
  });
});

describe('the language of the demo', () => {
  it('is Hebrew for a Hebrew phone and English for any other', () => {
    expect(languageOf('he')).toBe('he');
    expect(languageOf('he-IL')).toBe('he');
    expect(languageOf('he_IL')).toBe('he');
    expect(languageOf('iw-IL')).toBe('he');
    expect(languageOf('en-US')).toBe('en');
    expect(languageOf('fr-FR')).toBe('en');
    expect(languageOf('hello')).toBe('en');
    expect(languageOf(null)).toBe('en');
    // Whatever the platform reports, the answer is one of the two.
    expect(['en', 'he']).toContain(deviceLanguage());
  });
});
