// Reading a reply aloud in a voice chat (docs/EVERYDAY.md): what is never spoken, sentences from
// streamed text, and the privacy rule that only a voice of this device is ever used.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createSentenceStream, loadSpeechPreferences, localVoices, MAX_UNBROKEN_CHARS, pickLocalVoice, preferredVoice, saveSpeechPreferences,
  speakableText, SPEECH_RATES, speechLanguage, speechSource, splitSentences, withVoice,
} from "./voice-speech.ts";
import { applyEvent, emptyTranscript } from "./transcript.ts";

// --- sentences ---------------------------------------------------------------------------------

test("English text is split into sentences", () => {
  assert.deepEqual(splitSentences("Hello there. How are you? Fine! Bye"), ["Hello there.", "How are you?", "Fine!", "Bye"]);
  assert.deepEqual(splitSentences("First line\nSecond line\n\nThird."), ["First line", "Second line", "Third."]);
  assert.deepEqual(splitSentences('She said "stop." Then left.'), ['She said "stop."', "Then left."]);
  // A decimal, an abbreviation and an initial do not end a sentence.
  assert.deepEqual(splitSentences("It costs 3.5 dollars. Dr. Levi paid, e.g. in cash. J. Smith agreed."), ["It costs 3.5 dollars.", "Dr. Levi paid, e.g. in cash.", "J. Smith agreed."]);
  assert.deepEqual(splitSentences("Wait... really?! Yes."), ["Wait...", "really?!", "Yes."]);
  assert.deepEqual(splitSentences(""), []);
  assert.deepEqual(splitSentences(" ... !? \n - "), []);
});

test("Hebrew text is split into sentences", () => {
  assert.deepEqual(splitSentences("שלום לך. מה שלומך? הכול בסדר! להתראות"), ["שלום לך.", "מה שלומך?", "הכול בסדר!", "להתראות"]);
  assert.deepEqual(splitSentences("בדקתי את היומן.\nיש לך 2 פגישות מחר, ב־9.30 וב־14.00. רוצה שאזיז אחת?"), ["בדקתי את היומן.", "יש לך 2 פגישות מחר, ב־9.30 וב־14.00.", "רוצה שאזיז אחת?"]);
  assert.deepEqual(splitSentences("ד״ר כהן אמר: ״בסדר.״ ואז הלך."), ["ד״ר כהן אמר: ״בסדר.״ ואז הלך."]);
});

test("streamed text gives each finished sentence once, in order", () => {
  const stream = createSentenceStream();
  const full = "Hello there. I checked your calendar and found two meetings. Do you want the details?";
  const spoken = [];
  for (let length = 1; length <= full.length; length++) spoken.push(...stream.push(full.slice(0, length), false));
  assert.deepEqual(spoken, ["Hello there.", "I checked your calendar and found two meetings."]);
  // The last sentence has no white space after it yet: it is spoken when the message is complete.
  assert.deepEqual(stream.push(full, true), ["Do you want the details?"]);
  assert.deepEqual(stream.push(full, true), []);
});

test("streamed Hebrew gives each finished sentence once, in order", () => {
  const stream = createSentenceStream();
  const full = "בדקתי את היומן. יש לך שתי פגישות מחר. רוצה פרטים?";
  const spoken = [];
  for (let length = 1; length <= full.length; length++) spoken.push(...stream.push(full.slice(0, length), false));
  spoken.push(...stream.push(full, true));
  assert.deepEqual(spoken, ["בדקתי את היומן.", "יש לך שתי פגישות מחר.", "רוצה פרטים?"]);
});

test("a snapshot of the message so far (after a reconnect) does not repeat what was spoken", () => {
  const stream = createSentenceStream();
  assert.deepEqual(stream.push("One. Two. Thr", false), ["One.", "Two."]);
  assert.deepEqual(stream.push("One. Two. Three. Fo", false), ["Three."]);
  assert.deepEqual(stream.push("One. Two. Three. Four.", true), ["Four."]);
  // A call that starts in the middle of a message reads only what comes after.
  const late = createSentenceStream("Already written. ".length);
  assert.deepEqual(late.push("Already written. New part. ", false), ["New part."]);
  // A stored message shorter than what was streamed cannot run the offset past its end.
  const short = createSentenceStream();
  short.push("A long streamed sentence. And more ", false);
  assert.deepEqual(short.push("Short.", true), []);
});

test("a long run with no sentence end is cut at a space", () => {
  const stream = createSentenceStream();
  const words = "word ".repeat(80);
  assert.ok(words.length > MAX_UNBROKEN_CHARS);
  const [first] = stream.push(words, false);
  assert.ok(first.length > 200 && first.endsWith("word"));
  assert.deepEqual(stream.push("short", false), []);
});

// --- what is never read aloud ------------------------------------------------------------------

test("code blocks are never read, closed or still being written", () => {
  assert.equal(speakableText("Run this:\n```bash\nrm -rf build && npm test\n```\nThen tell me."), "Run this:\nThen tell me.");
  assert.equal(speakableText("~~~\nsecret = 1\n~~~\nDone."), "Done.");
  assert.equal(speakableText("Here:\n```js\nconst a = 1;"), "Here:");
  assert.equal(speakableText("Use `npm run build` now."), "Use now.");
  assert.equal(speakableText("Steps:\n\n    sudo make install\n\nFinished."), "Steps:\nFinished.");
  const stream = createSentenceStream();
  const spoken = [];
  const full = "Here is the script.\n```python\nprint('never spoken. ever')\nx = 1. y = 2\n```\nThat is all.";
  for (let length = 1; length <= full.length; length++) spoken.push(...stream.push(full.slice(0, length), false));
  spoken.push(...stream.push(full, true));
  assert.deepEqual(spoken, ["Here is the script.", "That is all."]);
  assert.ok(!spoken.join(" ").includes("print"));
});

test("URLs are never read: a link keeps its words, an address is dropped", () => {
  assert.equal(speakableText("See [the docs](https://example.com/a?b=1) for more."), "See the docs for more.");
  assert.equal(speakableText("Open https://example.com/path?x=1&y=2 and http://localhost:3000/chat."), "Open and.");
  assert.equal(speakableText("Go to www.example.com/page, then come back."), "Go to, then come back.");
  assert.equal(speakableText("<https://example.com> is the site"), "is the site");
  assert.equal(speakableText("[https://example.com/x](https://example.com/x) done"), "done");
  assert.equal(speakableText("![a chart](https://example.com/c.png) Look."), "Look.");
  assert.equal(speakableText("Read [the guide][1] first.\n\n[1]: https://example.com/guide"), "Read the guide first.");
  // An address still arriving is not started on.
  const stream = createSentenceStream();
  const spoken = [];
  const full = "Details are in [the report](https://example.com/r.pdf?a=1. b) and at https://example.com/x.y. Thanks.";
  for (let length = 1; length <= full.length; length++) spoken.push(...stream.push(full.slice(0, length), false));
  spoken.push(...stream.push(full, true));
  assert.ok(!/https?|example|\.com|pdf/.test(spoken.join(" ")), spoken.join(" | "));
  assert.equal(spoken.at(-1), "Thanks.");
});

test("Markdown marks, tables and HTML are not read", () => {
  assert.equal(speakableText("# Plan\n\n- **First** item\n- _Second_ item\n1. Third\n> quoted"), "Plan\nFirst item\nSecond item\nThird\nquoted");
  assert.equal(speakableText("| a | b |\n|---|---|\n| 1 | 2 |\nAfter the table."), "After the table.");
  assert.equal(speakableText("Hello <b>there</b><br/>friend"), "Hello there friend");
  assert.equal(speakableText("- [x] done\n- [ ] not done\n\n---\nEnd"), "done\nnot done\nEnd");
  assert.equal(speakableText("snake_case stays, ~~struck~~ too"), "snake_case stays, struck too");
});

test("only a bot's own message is a source of speech: receipts, tool output and cards never are", () => {
  assert.equal(speechSource({ kind: "assistant", text: "Hello" }), "Hello");
  const never = [
    { kind: "tool", name: "bash", summary: "ls", output: "secret.txt" },
    { kind: "tool_run", tools: [] },
    { kind: "approval", summary: "Run rm -rf", status: "pending", text: "Allow?" },
    { kind: "approval", summary: "Send email", status: "allowed", toolResult: { output: "sent" } },
    { kind: "chat_card", cardKind: "question", question: "Send it?", options: ["Yes", "No"], text: "Send it?" },
    { kind: "chat_card", cardKind: "connect", name: "Gmail" },
    { kind: "chat_card", cardKind: "call", phoneNumber: "+15551234567" },
    { kind: "needs_you", title: "Needs you", rows: [] },
    { kind: "user", text: "my own words" },
    { kind: "turn_end", status: "failed", error: "boom" },
    { kind: "team_job", brief: "do it", result: "done" },
    { kind: "team_notice", text: "refused" },
    { kind: "recalled", notes: [] },
    { kind: "compacted", summary: "earlier messages" },
    { kind: "session_reset", message: "reset" },
    { kind: "engine_switched", message: "switched" },
    { kind: "routine_change", name: "Daily" },
    { kind: "voice_chat", seconds: 5 },
    { kind: "assistant" },
    { kind: "assistant", text: 5 },
  ];
  for (const item of never) assert.equal(speechSource(item), null, item.kind);
});

test("a whole turn with tools, an approval and a question card speaks only the bot's sentences", () => {
  const event = (seq, type, data) => ({ seq, type, thread_id: 1, turn_id: 1, ts: "2026-12-02T10:00:00Z", data });
  let transcript = emptyTranscript();
  for (const e of [
    event(1, "turn.started", { prompt_text: "clean up the build folder" }),
    event(2, "assistant.message", { text: "I will remove the build folder.\n```bash\nrm -rf build\n```\nSee https://example.com/why." }),
    event(3, "tool.started", { call_id: "c1", name: "bash", summary: "rm -rf build", input: { command: "rm -rf build" } }),
    event(4, "approval.requested", { approval_id: "a1", tool: "bash", kind: "shell", summary: "Run rm -rf build", input: { command: "rm -rf build" } }),
    event(5, "approval.resolved", { approval_id: "a1", status: "allow" }),
    event(6, "tool.completed", { call_id: "c1", ok: true, output: "removed 214 files from /home/owner/build" }),
    event(7, "chat.card", { id: "a".repeat(32), kind: "question", question: "Rebuild now?", options: ["Yes", "No"] }),
    event(8, "assistant.message", { text: "Done." }),
    event(9, "turn.completed", {}),
  ]) transcript = applyEvent(transcript, e);
  const spoken = transcript.items.flatMap(item => {
    const source = speechSource(item);
    return source === null ? [] : createSentenceStream().push(source, true);
  });
  assert.deepEqual(spoken, ["I will remove the build folder.", "See.", "Done."]);
  const all = spoken.join(" ");
  for (const secret of ["rm -rf", "214 files", "/home/owner", "Rebuild now", "Yes", "example.com", "clean up"]) assert.ok(!all.includes(secret), secret);
});

// --- language and voice ------------------------------------------------------------------------

test("the language of a reply comes from its letters", () => {
  assert.equal(speechLanguage("שלום, מה שלומך?", "en"), "he");
  assert.equal(speechLanguage("Hello, how are you?", "he"), "en");
  assert.equal(speechLanguage("Hello, how are you?", "en"), "en");
  assert.equal(speechLanguage("Bonjour, comment ça va ?", "fr"), "fr");
  assert.equal(speechLanguage("Bonjour", "pt-BR"), "pt");
  // Mostly Hebrew with an English name is Hebrew; code does not count.
  assert.equal(speechLanguage("הקובץ README נשמר בתיקייה", "en"), "he");
  assert.equal(speechLanguage("שמרתי.\n```js\nconst message = 'a long english line of code here';\n```", "en"), "he");
  assert.equal(speechLanguage("Привет, как дела?", "en"), "ru");
  assert.equal(speechLanguage("مرحبا", "en"), "ar");
  assert.equal(speechLanguage("こんにちは、世界", "en"), "ja");
  assert.equal(speechLanguage("你好，世界", "en"), "zh");
  assert.equal(speechLanguage("안녕하세요", "en"), "ko");
  // Nothing to judge by: the interface language.
  assert.equal(speechLanguage("", "he"), "he");
  assert.equal(speechLanguage("123", "en"), "en");
});

const voice = (name, lang, localService, extra = {}) => ({ voiceURI: `uri:${name}`, name, lang, localService, ...extra });
const VOICES = [
  voice("Google US English", "en-US", false, { default: true }),
  voice("Cloud Hebrew", "he-IL", false),
  voice("Samantha", "en-US", true),
  voice("Daniel", "en-GB", true, { default: true }),
  voice("Carmit", "he-IL", true),
  voice("Thomas", "fr-FR", true),
  voice("Odd", "en-US", "true"),
  voice("Unknown", "en-US", undefined),
];

test("a voice that is not on this device is never chosen", () => {
  for (const language of ["en", "he", "fr", "de", "en-US", "iw"]) {
    for (const preferred of [undefined, null, "uri:Google US English", "uri:Cloud Hebrew", "uri:Odd", "uri:Unknown", "uri:Samantha"]) {
      const chosen = pickLocalVoice(VOICES, language, preferred);
      if (chosen !== null) assert.equal(chosen.localService, true, `${language} ${preferred}`);
    }
  }
  // Remote voices only: no voice at all, rather than a remote one.
  const remote = VOICES.filter(v => v.localService !== true);
  assert.equal(remote.length, 4);
  for (const language of ["en", "he"]) assert.equal(pickLocalVoice(remote, language, "uri:Google US English"), null);
  assert.deepEqual(localVoices(VOICES).map(v => v.name), ["Samantha", "Daniel", "Carmit", "Thomas"]);
  assert.deepEqual(localVoices(remote), []);
});

test("the voice matches the language of the reply", () => {
  assert.equal(pickLocalVoice(VOICES, "he").name, "Carmit");
  assert.equal(pickLocalVoice(VOICES, "he-IL").name, "Carmit");
  // Some browsers still report Hebrew as "iw".
  assert.equal(pickLocalVoice([voice("Old Hebrew", "iw-IL", true)], "he").name, "Old Hebrew");
  assert.equal(pickLocalVoice([voice("Underscore", "he_IL", true)], "he").name, "Underscore");
  assert.equal(pickLocalVoice(VOICES, "fr").name, "Thomas");
  // The device's default for the language, when it has one; otherwise the first.
  assert.equal(pickLocalVoice(VOICES, "en").name, "Daniel");
  assert.equal(pickLocalVoice(VOICES.filter(v => v.name !== "Daniel"), "en").name, "Samantha");
  // The remembered voice, when it is still here, local and of that language.
  assert.equal(pickLocalVoice(VOICES, "en", "uri:Samantha").name, "Samantha");
  assert.equal(pickLocalVoice(VOICES, "en", "uri:Carmit").name, "Daniel");
  assert.equal(pickLocalVoice(VOICES, "en", "uri:gone").name, "Daniel");
});

test("with no local voice for the language nothing is chosen, not even another language's voice", () => {
  assert.equal(pickLocalVoice(VOICES, "de"), null);
  assert.equal(pickLocalVoice(VOICES, "ru", "uri:Samantha"), null);
  assert.equal(pickLocalVoice([], "en"), null);
  assert.equal(pickLocalVoice(VOICES.filter(v => v.name !== "Carmit"), "he"), null);
  assert.deepEqual(localVoices(VOICES, "he").map(v => v.name), ["Carmit"]);
  assert.deepEqual(localVoices(VOICES, "ja"), []);
});

test("the voice and speed are remembered per device through guarded storage", () => {
  const data = new Map();
  const storage = () => ({ getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } });
  assert.deepEqual(loadSpeechPreferences(storage), { rate: 1, voices: {} });
  let preferences = withVoice({ rate: 1.2, voices: {} }, "he-IL", "uri:Carmit");
  preferences = withVoice(preferences, "en", "uri:Samantha");
  assert.equal(saveSpeechPreferences(preferences, storage), true);
  assert.deepEqual(loadSpeechPreferences(storage), { rate: 1.2, voices: { he: "uri:Carmit", en: "uri:Samantha" } });
  assert.equal(preferredVoice(preferences, "he"), "uri:Carmit");
  assert.equal(preferredVoice(preferences, "iw-IL"), "uri:Carmit");
  assert.equal(preferredVoice(preferences, "fr"), null);
  assert.ok(SPEECH_RATES.includes(1));
  // Blocked or broken storage is harmless.
  const blocked = () => { throw new Error("blocked"); };
  assert.deepEqual(loadSpeechPreferences(blocked), { rate: 1, voices: {} });
  assert.equal(saveSpeechPreferences(preferences, blocked), false);
  for (const junk of ["{", "null", "[]", '"x"', '{"rate":99,"voices":{"he":5,"EN":"x","xx":""}}', '{"rate":"fast","voices":[]}']) {
    data.set("chief.voiceChat.speech", junk);
    assert.deepEqual(loadSpeechPreferences(storage), { rate: 1, voices: {} }, junk);
  }
});
