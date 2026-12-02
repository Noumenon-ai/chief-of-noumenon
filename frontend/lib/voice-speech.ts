// Reading a bot's reply aloud in a voice chat (docs/EVERYDAY.md): what may be spoken, how the
// streamed text is cut into sentences, and which voice says it. Pure: no React, no browser API
// and no network, so node tests can load it.
//
// Privacy: a reply is spoken only by a voice the browser reports as `localService`, so its text
// never leaves the device. When there is no such voice for the reply's language nothing is
// spoken at all.
import { readBrowserValue, writeBrowserValue, type BrowserStorage } from "./browser-storage.ts";

// --- What is never read aloud ---------------------------------------------------------------

// Only a bot's own message is ever spoken. Receipts, tool steps and their output, approval,
// question and connect cards, hand-offs and every other row of the conversation are not.
export function speechSource(item: { kind: string; text?: unknown }): string | null {
  return item.kind === "assistant" && typeof item.text === "string" ? item.text : null;
}

// A message as it should be heard: code (fenced or inline), links' addresses, bare addresses,
// images, tables, HTML and Markdown marks are removed. Line breaks are kept as sentence ends.
export function speakableText(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    // Fenced code, closed or still open at the end of the text.
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, "\n")
    // Indented code.
    .replace(/^(?: {4,}|\t).*$/gm, "")
    .replace(/<(?:https?:\/\/|mailto:)[^>\s]*>/gi, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    // A link keeps its words unless the words are the address itself.
    .replace(/\[([^\]]*)\]\([^)]*\)/g, (_, words: string) => (/^\s*(?:https?:\/\/|www\.)/i.test(words) ? " " : words))
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/^\s*\[[^\]]+\]:\s+\S+.*$/gm, "")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,!?;:)\]'"]/gi, " ")
    // Tables and rules.
    .replace(/^\s*\|.*$/gm, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:>\s?)+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/[*~`]+/g, "")
    .replace(/(^|[^\p{L}\p{N}])_+|_+(?=[^\p{L}\p{N}]|$)/gu, "$1")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n\s*/g, "\n")
    .replace(/ +([.,!?;:])/g, "$1")
    .trim();
}

// --- Sentences --------------------------------------------------------------------------------

const ABBREVIATION = /(?:^|[\s(])(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|no|fig|approx|\p{L})$/iu;

// Where sentences end in `text`: the index just past each end mark, when white space follows.
function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  const mark = /[.!?…。！？׃]+["'”’)\]]*(?=\s)|[。！？]+|\n+/gu;
  for (let match = mark.exec(text); match; match = mark.exec(text)) {
    const at = match.index + match[0].length;
    // "Dr. Levi" and "e.g. this" do not end a sentence; a number such as 3.5 has no space after the dot.
    if (match[0].startsWith(".") && match[0].length === 1 && ABBREVIATION.test(text.slice(Math.max(0, match.index - 8), match.index))) continue;
    ends.push(at);
  }
  return ends;
}

// Clean text cut into sentences worth saying (each has at least one letter or digit).
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const end of [...sentenceEnds(text), text.length]) {
    const piece = text.slice(from, end).replace(/\s+/g, " ").trim();
    from = end;
    if (/[\p{L}\p{N}]/u.test(piece)) out.push(piece);
  }
  return out;
}

// A sentence with no end in sight is cut at a space once it is this long.
export const MAX_UNBROKEN_CHARS = 280;

// Turns a message that is still being written into sentences, each returned once. Call `push`
// with the whole text so far; `final` flushes what is left. Text inside a code fence that has
// not closed yet is held back, so a half-written block is never read.
export function createSentenceStream(startOffset = 0) {
  let offset = startOffset;
  return {
    push(text: string, final: boolean): string[] {
      if (offset > text.length) offset = text.length;
      let cut = text.length;
      if (!final) {
        const pending = text.slice(offset);
        const ends = sentenceEnds(pending);
        if (ends.length > 0) cut = offset + ends[ends.length - 1];
        else if (pending.length > MAX_UNBROKEN_CHARS && pending.lastIndexOf(" ") > 0) cut = offset + pending.lastIndexOf(" ");
        else return [];
        // An open fence: stop before it.
        const fences = [...text.slice(0, cut).matchAll(/```|~~~/g)];
        if (fences.length % 2 === 1) cut = fences[fences.length - 1].index;
        // A link whose address is still arriving: stop before it.
        const link = /\[[^\]\n]*(?:\]\([^)\n]*)?$/.exec(text.slice(0, cut));
        if (link) cut = Math.min(cut, link.index);
        if (cut <= offset) return [];
      }
      const chunk = text.slice(offset, cut);
      offset = cut;
      return splitSentences(speakableText(chunk));
    },
    reset(next = 0) { offset = next; },
    offset() { return offset; },
  };
}

// --- The language of a reply ------------------------------------------------------------------

const SCRIPTS: [string, RegExp][] = [
  ["he", /\p{Script=Hebrew}/gu],
  ["ar", /\p{Script=Arabic}/gu],
  ["ru", /\p{Script=Cyrillic}/gu],
  ["ko", /\p{Script=Hangul}/gu],
  ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ["zh", /\p{Script=Han}/gu],
  ["el", /\p{Script=Greek}/gu],
  ["th", /\p{Script=Thai}/gu],
  ["hi", /\p{Script=Devanagari}/gu],
];
const LATIN = /\p{Script=Latin}/gu;

function primary(tag: string): string {
  const code = tag.toLowerCase().split(/[-_]/)[0];
  return code === "iw" ? "he" : code;
}

// The language a reply is written in, judged by its letters: Hebrew text is Hebrew whatever the
// interface language is. Text in Latin letters is taken to be in `fallback` (the interface
// language) when that is a Latin-script language, and English otherwise.
export function speechLanguage(text: string, fallback: string): string {
  const clean = speakableText(text);
  const counts = SCRIPTS.map(([code, pattern]) => [code, (clean.match(pattern) ?? []).length] as const);
  const latin = (clean.match(LATIN) ?? []).length;
  // Japanese writes with Han too: any kana makes the text Japanese.
  const kana = counts.find(([code]) => code === "ja")?.[1] ?? 0;
  const [best, most] = counts.reduce((a, b) => (b[1] > a[1] ? b : a));
  const base = primary(fallback || "en");
  const fallbackScript = SCRIPTS.some(([code]) => code === base) || ["uk", "bg", "sr", "fa", "ur", "yi"].includes(base);
  if (most === 0 && latin === 0) return base;
  if (latin > most) return fallbackScript ? "en" : base;
  if (kana > 0 && (best === "zh" || best === "ja")) return "ja";
  // The interface language wins among languages that share the script (Ukrainian, Persian, Yiddish).
  const shared: Record<string, string[]> = { ru: ["uk", "bg", "sr"], ar: ["fa", "ur"], he: ["yi"] };
  return shared[best]?.includes(base) ? base : best;
}

// --- Which voice ------------------------------------------------------------------------------

export type VoiceLike = { voiceURI: string; name: string; lang: string; localService: boolean; default?: boolean };

// The voices that synthesize on this device. Anything not reported as local is never used.
export function localVoices<T extends VoiceLike>(voices: readonly T[], language?: string): T[] {
  return voices.filter(voice => voice.localService === true && (language === undefined || primary(voice.lang) === primary(language)));
}

// The voice for a reply in `language`: the remembered one if it is still here, local and of that
// language; otherwise the device's default for the language; otherwise the first. Null when the
// device has no local voice for the language: then the reply is not spoken.
export function pickLocalVoice<T extends VoiceLike>(voices: readonly T[], language: string, preferredURI?: string | null): T | null {
  const fitting = localVoices(voices, language);
  return fitting.find(voice => preferredURI && voice.voiceURI === preferredURI)
    ?? fitting.find(voice => voice.default === true)
    ?? fitting[0]
    ?? null;
}

// --- What this device remembers ----------------------------------------------------------------

export const SPEECH_RATES = [0.8, 1, 1.2, 1.5] as const;
export type SpeechPreferences = { rate: number; voices: Record<string, string> };
const PREFERENCES_KEY = "chief.voiceChat.speech";
const defaultStorage: BrowserStorage = () => localStorage;

export function loadSpeechPreferences(storage: BrowserStorage = defaultStorage): SpeechPreferences {
  const fallback: SpeechPreferences = { rate: 1, voices: {} };
  const raw = readBrowserValue(storage, PREFERENCES_KEY);
  if (!raw) return fallback;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return fallback;
    const { rate, voices } = saved as { rate?: unknown; voices?: unknown };
    const chosen: Record<string, string> = {};
    if (voices && typeof voices === "object" && !Array.isArray(voices)) {
      for (const [language, uri] of Object.entries(voices).slice(0, 40)) {
        if (/^[a-z]{2,3}$/.test(language) && typeof uri === "string" && uri.length > 0 && uri.length <= 300) chosen[language] = uri;
      }
    }
    return { rate: SPEECH_RATES.includes(rate as (typeof SPEECH_RATES)[number]) ? (rate as number) : 1, voices: chosen };
  } catch { return fallback; }
}

export function saveSpeechPreferences(preferences: SpeechPreferences, storage: BrowserStorage = defaultStorage): boolean {
  return writeBrowserValue(storage, PREFERENCES_KEY, JSON.stringify(preferences));
}

export function withVoice(preferences: SpeechPreferences, language: string, voiceURI: string): SpeechPreferences {
  return { ...preferences, voices: { ...preferences.voices, [primary(language)]: voiceURI } };
}

export function preferredVoice(preferences: SpeechPreferences, language: string): string | null {
  return preferences.voices[primary(language)] ?? null;
}
