// Voice chat with one bot (docs/EVERYDAY.md): hearing the end of a sentence, whose turn it is,
// and what may be sent. The safety rule is tested here: nothing spoken answers anything.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  callPhase, callSeconds, callStep, cleanTranscript, createVoiceActivityDetector, formatCallLength, initialCall, isEchoOfSpeech,
  maySpeakReply, micMode, parseVoiceChatEnded, rmsLevel, VAD_DEFAULTS, voiceChatProblem, waitingForOwner,
} from "./voice-chat.ts";
import { applyEvent, emptyTranscript } from "./transcript.ts";
import { translate } from "./i18n.ts";
import { voiceChatHebrew, voiceChatMessages } from "./locales/voice-chat.ts";

// --- the voice activity detector -------------------------------------------------------------

// Feeds `ms` of sound at one level, a frame every 50 ms, and returns what the detector said.
function feed(vad, clock, level, ms, mode = "open") {
  const events = [];
  for (let passed = 0; passed < ms; passed += 50) {
    clock.now += 50;
    events.push(...vad.push(level, clock.now, mode));
  }
  return events;
}
const types = events => events.map(event => event.type);

test("silence ends an utterance, and only after the silence has lasted", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  assert.deepEqual(types(feed(vad, clock, 0.005, 500)), []);
  assert.deepEqual(types(feed(vad, clock, 0.2, 1000)), ["candidate", "speech_start"]);
  assert.equal(vad.hearing(), true);
  // A short pause between words does not end it.
  assert.deepEqual(types(feed(vad, clock, 0.005, 500)), []);
  assert.deepEqual(types(feed(vad, clock, 0.2, 500)), []);
  assert.deepEqual(types(feed(vad, clock, 0.005, VAD_DEFAULTS.silenceEndMs - 50)), []);
  const [end] = feed(vad, clock, 0.005, 100);
  assert.equal(end.type, "utterance");
  assert.equal(end.reason, "silence");
  assert.equal(end.bargeIn, false);
  assert.ok(end.voicedMs >= 1400 && end.voicedMs <= 1600, String(end.voicedMs));
  assert.ok(end.endedAt - end.startedAt >= 2000);
  assert.equal(vad.hearing(), false);
  assert.equal(vad.idle(), true);
});

test("a click, a cough or a short burst is not an utterance", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  // Shorter than the start hold: never opens.
  assert.deepEqual(types(feed(vad, clock, 0.5, 100)), ["candidate"]);
  assert.deepEqual(types(feed(vad, clock, 0.005, 2000)), []);
  // Opens, but holds less voice than the minimum: dropped, not sent.
  assert.deepEqual(types(feed(vad, clock, 0.5, 200)), ["candidate", "speech_start"]);
  assert.deepEqual(types(feed(vad, clock, 0.005, 1000)), ["discard"]);
  assert.ok(VAD_DEFAULTS.minSpeechMs > VAD_DEFAULTS.startHoldMs);
});

test("an utterance is cut at the maximum length", () => {
  const vad = createVoiceActivityDetector({ maxUtteranceMs: 3000 }), clock = { now: 0 };
  const events = feed(vad, clock, 0.3, 3500);
  const cut = events.find(event => event.type === "utterance");
  assert.equal(cut.reason, "max");
  assert.ok(cut.endedAt - cut.startedAt >= 3000 && cut.endedAt - cut.startedAt <= 3100);
  assert.equal(VAD_DEFAULTS.maxUtteranceMs, 60_000);
});

test("steady room noise is not speech, and speech is still heard over it", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  // Below the start level: nothing, however long.
  assert.deepEqual(types(feed(vad, clock, 0.03, 10_000)), []);
  // The threshold has risen with the room, so a slightly louder hum is still nothing.
  assert.ok(vad.threshold("open") > 0.06, String(vad.threshold("open")));
  assert.deepEqual(types(feed(vad, clock, 0.06, 5000)), []);
  // A voice well above it opens an utterance, and the hum afterwards counts as silence.
  assert.deepEqual(types(feed(vad, clock, 0.5, 600)), ["candidate", "speech_start"]);
  assert.deepEqual(types(feed(vad, clock, 0.06, 1200)), ["utterance"]);
});

test("garbage levels are treated as silence and a stalled timer adds no voice", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  for (const level of [NaN, -1, Infinity, undefined]) assert.deepEqual(vad.push(level, (clock.now += 50), "open").filter(e => e.type !== "candidate"), []);
  vad.reset();
  feed(vad, clock, 0.3, 400);
  clock.now += 60_000; // the tab slept for a minute
  const [end] = vad.push(0.005, clock.now, "open");
  assert.equal(end.type, "utterance");
  assert.ok(end.voicedMs < 1000);
});

test("the echo guard: while the bot speaks the microphone is ignored unless the level clearly exceeds the echo", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  // The bot's own voice coming back at a level that would open an utterance when listening.
  assert.ok(0.1 > VAD_DEFAULTS.startLevel);
  assert.deepEqual(types(feed(vad, clock, 0.1, 5000, "guarded")), []);
  // A loud speaker: far above the fixed barge-in level, still ignored, because it is the echo.
  const loud = createVoiceActivityDetector(), loudClock = { now: 0 };
  assert.deepEqual(types(feed(loud, loudClock, 0.25, 5000, "guarded")), []);
  assert.ok(loud.threshold("guarded") >= 0.25 * VAD_DEFAULTS.bargeInEchoRatio - 0.01, String(loud.threshold("guarded")));
  // The owner, clearly louder than that echo, interrupts.
  const events = feed(loud, loudClock, 0.95, 400, "guarded");
  assert.deepEqual(types(events), ["candidate", "speech_start"]);
  assert.equal(events[0].guarded, true);
  assert.equal(events[1].bargeIn, true);
});

test("the echo guard needs both the fixed level and the hold time", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  feed(vad, clock, 0.01, 1000, "guarded");
  // Above the listening threshold, below the barge-in level: ignored.
  assert.deepEqual(types(feed(vad, clock, VAD_DEFAULTS.bargeInLevel - 0.02, 2000, "guarded")), []);
  // Loud but shorter than the hold: a candidate, never an interruption.
  assert.deepEqual(types(feed(vad, clock, 0.6, VAD_DEFAULTS.bargeInHoldMs - 50, "guarded")), ["candidate"]);
  assert.deepEqual(types(feed(vad, clock, 0.01, 500, "guarded")), []);
  // Loud for long enough: an interruption.
  assert.deepEqual(types(feed(vad, clock, 0.6, VAD_DEFAULTS.bargeInHoldMs + 100, "guarded")), ["candidate", "speech_start"]);
});

test("nothing can interrupt while the echo is first measured, or in the tail after speech", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  assert.deepEqual(types(feed(vad, clock, 0.9, VAD_DEFAULTS.echoLearnMs, "guarded")), []);
  const tail = createVoiceActivityDetector(), tailClock = { now: 0 };
  feed(tail, tailClock, 0.05, 2000, "guarded");
  // Speech just ended: the room still rings at a level that would count when listening.
  assert.deepEqual(types(feed(tail, tailClock, 0.1, VAD_DEFAULTS.echoTailMs - 50, "open")), []);
  // When the tail has passed the detector says so once, and then listens normally.
  assert.deepEqual(types(feed(tail, tailClock, 0.005, 200, "open")), ["guard_end"]);
  assert.deepEqual(types(feed(tail, tailClock, 0.1, 400, "open")), ["candidate", "speech_start"]);
});

test("the default guard cannot let the bot answer itself: its own speech never becomes an utterance", () => {
  // The bot speaks sentence after sentence, with gaps, at every plausible echo level.
  for (const echo of [0.02, 0.05, 0.1, 0.2, 0.4, 0.8]) {
    const vad = createVoiceActivityDetector(), clock = { now: 0 };
    const heard = [];
    for (let sentence = 0; sentence < 6; sentence++) {
      heard.push(...feed(vad, clock, echo, 2500, "guarded"));
      heard.push(...feed(vad, clock, echo / 3, 300, "open")); // the tail, between sentences
    }
    assert.deepEqual(heard.filter(event => event.type === "speech_start" || event.type === "utterance"), [], `echo ${echo}`);
  }
});

test("closing the microphone mid-word drops what was heard", () => {
  const vad = createVoiceActivityDetector(), clock = { now: 0 };
  feed(vad, clock, 0.3, 500);
  assert.deepEqual(vad.push(0.3, (clock.now += 50), "off"), [{ type: "discard", reason: "closed" }]);
  assert.deepEqual(types(feed(vad, clock, 0.3, 3000, "off")), []);
  assert.equal(vad.hearing(), false);
});

test("rmsLevel measures a block of samples", () => {
  assert.equal(rmsLevel([]), 0);
  assert.equal(rmsLevel(new Float32Array(64)), 0);
  assert.ok(Math.abs(rmsLevel(Float32Array.from({ length: 64 }, (_, i) => (i % 2 ? 0.5 : -0.5))) - 0.5) < 1e-6);
});

// --- transcripts -------------------------------------------------------------------------------

test("empty and noise-only transcripts are dropped", () => {
  for (const noise of ["", "   ", "\n", "...", "…", "?!", "[BLANK_AUDIO]", "(music)", "[Music] [Applause]", "*sighs*", "♪♪", "​‎", null, undefined, 7, {}]) {
    assert.equal(cleanTranscript(noise), "", JSON.stringify(noise));
  }
  assert.equal(cleanTranscript("  what is  next? "), "what is next?");
  assert.equal(cleanTranscript("[BLANK_AUDIO] okay"), "okay");
  // A lone filler sound is dropped; real one-word answers and fillers inside a sentence stay.
  for (const filler of ["Oh", "oh.", "Um...", "Hmm", "אה", "אוי!"]) assert.equal(cleanTranscript(filler), "", filler);
  for (const kept of ["Yes", "No.", "ok", "Oh, send it", "כן", "אה, תשלח"]) assert.notEqual(cleanTranscript(kept), "", kept);
  assert.equal(cleanTranscript("שלום, מה שלומך?"), "שלום, מה שלומך?");
  assert.equal(cleanTranscript("x".repeat(20_000)).length, 8000);
});

test("the bot's own words coming back are recognised as echo", () => {
  const spoken = ["I checked your calendar.", "You have two meetings tomorrow morning."];
  assert.equal(isEchoOfSpeech("you have two meetings", spoken), true);
  assert.equal(isEchoOfSpeech("Two meetings tomorrow morning", spoken), true);
  assert.equal(isEchoOfSpeech("calendar", spoken), true);
  assert.equal(isEchoOfSpeech("checked calendar meetings tomorrow you", spoken), true);
  assert.equal(isEchoOfSpeech("wait, cancel the second one", spoken), false);
  assert.equal(isEchoOfSpeech("stop", spoken), false);
  assert.equal(isEchoOfSpeech("", spoken), false);
  assert.equal(isEchoOfSpeech("hello", []), false);
  assert.equal(isEchoOfSpeech("יש לך שתי פגישות", ["בדקתי. יש לך שתי פגישות מחר."]), true);
});

// --- the turn state machine ------------------------------------------------------------------

// Runs events through the machine and collects every effect.
function play(events, from = initialCall()) {
  let state = from;
  const effects = [];
  for (const event of events) {
    const step = callStep(state, event);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
const active = (...events) => play([{ type: "start" }, { type: "started" }, ...events]);
const sends = effects => effects.filter(effect => effect.type === "send").map(effect => effect.text);
const kinds = effects => effects.map(effect => effect.type);

test("a call starts, listens, thinks, speaks and listens again", () => {
  assert.equal(callPhase(initialCall()), "idle");
  let { state } = play([{ type: "start" }]);
  assert.equal(callPhase(state), "starting");
  assert.equal(micMode(state), "off");
  ({ state } = play([{ type: "started" }], state));
  assert.equal(callPhase(state), "listening");
  assert.equal(micMode(state), "open");

  let step = play([{ type: "speech_start", bargeIn: false }], state);
  assert.equal(callPhase(step.state), "listening");
  assert.equal(step.state.hearing, true);
  step = play([{ type: "utterance" }], step.state);
  assert.deepEqual(step.effects, [{ type: "transcribe", generation: 0 }]);
  assert.equal(callPhase(step.state), "thinking");

  step = play([{ type: "transcript", generation: 0, text: " what is next? " }], step.state);
  assert.deepEqual(step.effects, [{ type: "send", text: "what is next?" }]);
  assert.equal(callPhase(step.state), "thinking");
  step = play([{ type: "sent" }], step.state);
  assert.deepEqual(kinds(step.effects), ["await_reply"]);
  assert.equal(callPhase(step.state), "thinking");
  assert.equal(step.state.spokenMessages, 1);

  step = play([{ type: "bot", busy: true }], step.state);
  assert.equal(callPhase(step.state), "thinking");
  step = play([{ type: "speech", speaking: true }], step.state);
  assert.equal(callPhase(step.state), "speaking");
  assert.equal(micMode(step.state), "guarded");
  step = play([{ type: "bot", busy: false }, { type: "speech", speaking: false }], step.state);
  assert.equal(callPhase(step.state), "listening");
  assert.equal(micMode(step.state), "open");
});

test("a reply that never visibly starts does not leave the call thinking for ever", () => {
  const { state } = active({ type: "utterance" }, { type: "transcript", generation: 0, text: "hello" }, { type: "sent" });
  assert.equal(callPhase(state), "thinking");
  assert.equal(callPhase(play([{ type: "reply_timeout" }], state).state), "listening");
});

test("barge-in stops speech at once, returns to listening and keeps the rest of that answer silent", () => {
  const speaking = active({ type: "bot", busy: true }, { type: "speech", speaking: true }).state;
  assert.equal(maySpeakReply(speaking), true);
  const step = play([{ type: "speech_start", bargeIn: true }], speaking);
  assert.deepEqual(step.effects, [{ type: "stop_speech" }]);
  assert.equal(callPhase(step.state), "listening");
  assert.equal(step.state.speaking, false);
  assert.equal(maySpeakReply(step.state), false);
  // The interruption is held while the bot is still writing, and sent when it is free.
  const held = play([{ type: "utterance" }, { type: "transcript", generation: 0, text: "wait, not that one" }], step.state);
  assert.deepEqual(sends(held.effects), []);
  assert.equal(held.state.held, "wait, not that one");
  assert.equal(callPhase(held.state), "thinking");
  const freed = play([{ type: "bot", busy: false }], held.state);
  assert.deepEqual(sends(freed.effects), ["wait, not that one"]);
  // The next answer is read aloud again.
  assert.equal(maySpeakReply(play([{ type: "sent" }, { type: "bot", busy: true }], freed.state).state), true);
});

test("words said while the bot is busy are joined and sent as one message when it is free", () => {
  const { state, effects } = active({ type: "bot", busy: true },
    { type: "utterance" }, { type: "transcript", generation: 0, text: "first" },
    { type: "utterance" }, { type: "transcript", generation: 0, text: "second" });
  assert.deepEqual(sends(effects), []);
  assert.deepEqual(sends(play([{ type: "bot", busy: false }], state).effects), ["first second"]);
});

test("a message the bot was too busy to take is kept and tried again", () => {
  const sent = active({ type: "utterance" }, { type: "transcript", generation: 0, text: "hello" });
  const failed = play([{ type: "send_failed", text: "hello", retry: true }], sent.state);
  assert.deepEqual(kinds(failed.effects), ["retry_later"]);
  assert.equal(failed.state.held, "hello");
  assert.deepEqual(sends(play([{ type: "retry" }], failed.state).effects), ["hello"]);
  // A refusal that will not go away is dropped, not repeated.
  const refused = play([{ type: "send_failed", text: "hello", retry: false }], sent.state);
  assert.deepEqual(refused.effects, []);
  assert.equal(refused.state.held, null);
  assert.deepEqual(sends(play([{ type: "retry" }, { type: "bot", busy: false }], refused.state).effects), []);
});

test("an empty or noise-only transcript sends nothing and the call keeps listening", () => {
  for (const text of ["", "  ", "...", "[BLANK_AUDIO]", "(music)"]) {
    const { state, effects } = active({ type: "utterance" }, { type: "transcript", generation: 0, text });
    assert.deepEqual(sends(effects), [], JSON.stringify(text));
    assert.equal(callPhase(state), "listening");
    assert.equal(state.spokenMessages, 0);
  }
  const failed = active({ type: "utterance" }, { type: "transcribe_failed", generation: 0 });
  assert.equal(callPhase(failed.state), "listening");
});

test("while something waits for the owner the call pauses, says the phrase once, and resumes after the answer", () => {
  const speaking = active({ type: "bot", busy: true }, { type: "speech", speaking: true }).state;
  const paused = play([{ type: "waiting", waiting: true }], speaking);
  assert.deepEqual(kinds(paused.effects), ["stop_speech", "discard_audio", "say_waiting_phrase"]);
  assert.equal(callPhase(paused.state), "paused");
  assert.equal(micMode(paused.state), "off");
  assert.equal(maySpeakReply(paused.state), false);
  // The same wait reported again says nothing more.
  assert.deepEqual(play([{ type: "waiting", waiting: true }], paused.state).effects, []);
  // The phrase itself playing does not open the microphone.
  const phrase = play([{ type: "speech", speaking: true }], paused.state).state;
  assert.equal(callPhase(phrase), "paused");
  assert.equal(micMode(phrase), "off");
  // The owner answers on screen: the call goes on.
  const resumed = play([{ type: "speech", speaking: false }, { type: "waiting", waiting: false }], phrase);
  assert.deepEqual(resumed.effects, []);
  assert.equal(callPhase(resumed.state), "thinking");
  assert.equal(callPhase(play([{ type: "bot", busy: false }], resumed.state).state), "listening");
  // A second approval later is announced again, once.
  assert.deepEqual(kinds(play([{ type: "waiting", waiting: true }], resumed.state).effects), ["stop_speech", "discard_audio", "say_waiting_phrase"]);
});

test("a call that opens onto something already waiting says the phrase once", () => {
  const { state, effects } = play([{ type: "start" }, { type: "waiting", waiting: true }, { type: "started" }]);
  assert.deepEqual(kinds(effects), ["say_waiting_phrase"]);
  assert.equal(callPhase(state), "paused");
});

const ANSWERS = ["yes", "Yes.", "allow", "approve", "approved", "deny", "no", "always allow", "ok do it", "כן", "אשר", "לא"];

test("yes, allow or approve are never an answer: there is no effect that answers anything", () => {
  const allowed = new Set(["stop_speech", "discard_audio", "transcribe", "send", "retry_later", "await_reply", "say_waiting_phrase", "start_reconnect_timer", "clear_reconnect_timer", "end"]);
  for (const word of ANSWERS) {
    // With nothing waiting, the word is an ordinary message to the bot and nothing else.
    const free = active({ type: "utterance" }, { type: "transcript", generation: 0, text: word });
    assert.deepEqual(free.effects, [{ type: "transcribe", generation: 0 }, { type: "send", text: word }]);
    // With an approval waiting, every way the word can arrive produces no message at all.
    const waiting = active({ type: "bot", busy: true }, { type: "waiting", waiting: true }).state;
    const arrivals = [
      [{ type: "speech_start", bargeIn: false }, { type: "utterance" }, { type: "transcript", generation: waiting.generation, text: word }],
      [{ type: "speech_start", bargeIn: true }, { type: "utterance" }, { type: "transcript", generation: 0, text: word }],
      [{ type: "transcript", generation: waiting.generation, text: word }, { type: "retry" }, { type: "bot", busy: false }, { type: "sent" }],
      [{ type: "send_failed", text: word, retry: true }, { type: "retry" }, { type: "bot", busy: false }],
    ];
    for (const events of arrivals) {
      const result = play(events, waiting);
      assert.deepEqual(sends(result.effects), [], `${word}: ${JSON.stringify(events)}`);
      assert.ok(!kinds(result.effects).includes("transcribe"), word);
      assert.equal(result.state.held, null);
      for (const effect of result.effects) assert.ok(allowed.has(effect.type), effect.type);
      // After the owner answers on screen, the word said during the wait is still not sent.
      assert.deepEqual(sends(play([{ type: "waiting", waiting: false }, { type: "bot", busy: false }, { type: "retry" }], result.state).effects), [], word);
    }
  }
});

test("a word said just before an approval appeared is forgotten, even if its transcript arrives late", () => {
  for (const word of ANSWERS) {
    // Recorded and being transcribed, then the approval appears, then the transcript returns.
    const before = active({ type: "bot", busy: true }, { type: "utterance" });
    const result = play([{ type: "waiting", waiting: true }, { type: "transcript", generation: 0, text: word },
      { type: "waiting", waiting: false }, { type: "bot", busy: false }, { type: "retry" }], before.state);
    assert.deepEqual(sends(result.effects), [], word);
    // Transcribed and held for the busy bot, then the approval appears.
    const held = active({ type: "bot", busy: true }, { type: "utterance" }, { type: "transcript", generation: 0, text: word });
    assert.equal(held.state.held, word);
    const dropped = play([{ type: "waiting", waiting: true }, { type: "waiting", waiting: false }, { type: "bot", busy: false }], held.state);
    assert.deepEqual(sends(dropped.effects), [], word);
  }
});

test("hang up ends the call from every state", () => {
  const states = {
    starting: play([{ type: "start" }]).state,
    listening: active().state,
    hearing: active({ type: "speech_start", bargeIn: false }).state,
    transcribing: active({ type: "utterance" }).state,
    thinking: active({ type: "bot", busy: true }).state,
    speaking: active({ type: "bot", busy: true }, { type: "speech", speaking: true }).state,
    paused: active({ type: "waiting", waiting: true }).state,
    muted: active({ type: "mute", muted: true }).state,
    reconnecting: active({ type: "connection", online: false }).state,
    holding: active({ type: "bot", busy: true }, { type: "utterance" }, { type: "transcript", generation: 0, text: "held" }).state,
  };
  for (const [name, state] of Object.entries(states)) {
    const { state: ended, effects } = play([{ type: "hang_up" }], state);
    assert.equal(callPhase(ended), "ended", name);
    assert.equal(ended.endReason, "hang_up", name);
    assert.equal(micMode(ended), "off", name);
    assert.deepEqual(kinds(effects), ["stop_speech", "discard_audio", "clear_reconnect_timer", "end"], name);
    assert.deepEqual(effects.at(-1), { type: "end", reason: "hang_up" }, name);
    // Nothing happens after the end: a late transcript is not sent, a second hang up does nothing.
    const after = play([{ type: "transcript", generation: ended.generation, text: "late" }, { type: "bot", busy: false }, { type: "retry" },
      { type: "hang_up" }, { type: "speech_start", bargeIn: true }, { type: "waiting", waiting: true }], ended);
    assert.deepEqual(after.effects, [], name);
    assert.equal(after.state, ended, name);
  }
  assert.equal(callPhase(play([{ type: "hang_up" }]).state), "idle");
});

test("leaving, a lost microphone and an error end the call with their reason", () => {
  for (const reason of ["left", "microphone", "error", "connection"]) {
    const { state, effects } = play([{ type: "end", reason }], active({ type: "speech", speaking: true }).state);
    assert.equal(state.endReason, reason);
    assert.deepEqual(effects.at(-1), { type: "end", reason });
  }
});

test("a dropped connection is recovered briefly, then the call ends with the reason", () => {
  const lost = play([{ type: "connection", online: false }], active({ type: "utterance" }).state);
  assert.deepEqual(kinds(lost.effects), ["discard_audio", "start_reconnect_timer"]);
  assert.equal(callPhase(lost.state), "reconnecting");
  assert.equal(micMode(lost.state), "off");
  // What was being transcribed when it dropped is forgotten.
  assert.deepEqual(sends(play([{ type: "transcript", generation: 0, text: "lost words" }], lost.state).effects), []);
  // It comes back in time: the call goes on.
  const back = play([{ type: "connection", online: true }], lost.state);
  assert.deepEqual(kinds(back.effects), ["clear_reconnect_timer"]);
  assert.equal(callPhase(back.state), "listening");
  assert.deepEqual(play([{ type: "reconnect_timeout" }], back.state).effects, []);
  // It does not: the call ends, and says why.
  const failed = play([{ type: "reconnect_timeout" }], lost.state);
  assert.equal(callPhase(failed.state), "ended");
  assert.equal(failed.state.endReason, "connection");
  assert.deepEqual(failed.effects.at(-1), { type: "end", reason: "connection" });
});

test("mute closes the microphone, drops what was being said, and unmute opens it", () => {
  const muted = play([{ type: "mute", muted: true }], active({ type: "speech_start", bargeIn: false }).state);
  assert.deepEqual(kinds(muted.effects), ["discard_audio"]);
  assert.equal(callPhase(muted.state), "muted");
  assert.equal(micMode(muted.state), "off");
  assert.deepEqual(kinds(play([{ type: "utterance" }], muted.state).effects), ["discard_audio"]);
  const open = play([{ type: "mute", muted: false }], muted.state);
  assert.equal(callPhase(open.state), "listening");
  assert.equal(micMode(open.state), "open");
  // The bot is still heard while muted.
  assert.equal(callPhase(play([{ type: "speech", speaking: true }], muted.state).state), "speaking");
  assert.equal(maySpeakReply(muted.state), true);
});

test("a new call starts clean after one ended", () => {
  const ended = play([{ type: "hang_up" }], active({ type: "mute", muted: true }, { type: "utterance" }).state).state;
  const again = play([{ type: "start" }, { type: "started" }], ended).state;
  assert.equal(callPhase(again), "listening");
  assert.equal(again.spokenMessages, 0);
  assert.equal(again.muted, false);
});

// --- what is waiting, support, the card --------------------------------------------------------

test("the call waits for approvals and for cards shown after the owner's last message", () => {
  const user = { kind: "user" }, bot = { kind: "assistant" };
  assert.equal(waitingForOwner([]), false);
  assert.equal(waitingForOwner([user, bot]), false);
  assert.equal(waitingForOwner([user, { kind: "approval", status: "pending" }]), true);
  assert.equal(waitingForOwner([{ kind: "approval", status: "pending" }, user, bot]), true);
  assert.equal(waitingForOwner([user, { kind: "approval", status: "allowed" }, { kind: "approval", status: "denied" }]), false);
  for (const cardKind of ["question", "connect", "bot_test"]) {
    assert.equal(waitingForOwner([user, bot, { kind: "chat_card", cardKind, answer: null }]), true, cardKind);
    assert.equal(waitingForOwner([user, bot, { kind: "chat_card", cardKind, answer: "Yes" }]), false, cardKind);
    // An old card the conversation has moved past does not hold a call for ever.
    assert.equal(waitingForOwner([{ kind: "chat_card", cardKind, answer: null }, user, bot]), false, cardKind);
  }
  for (const cardKind of ["welcome", "brief", "call", "bot_test_result"]) assert.equal(waitingForOwner([user, { kind: "chat_card", cardKind, answer: null }]), false, cardKind);
});

test("a browser that cannot hold a voice chat gets one plain reason", () => {
  const ok = { secureContext: true, capture: true, transcription: true, speech: true };
  assert.equal(voiceChatProblem(ok), null);
  assert.equal(voiceChatProblem({ ...ok, secureContext: false, capture: false }), "voiceChat.problem.secure");
  assert.equal(voiceChatProblem({ ...ok, capture: false }), "voiceChat.problem.capture");
  assert.equal(voiceChatProblem({ ...ok, transcription: false }), "voiceChat.problem.transcription");
  assert.equal(voiceChatProblem({ ...ok, speech: false }), "voiceChat.problem.speech");
  for (const key of ["secure", "capture", "transcription", "speech"]) assert.ok(voiceChatMessages[`voiceChat.problem.${key}`].endsWith("."));
});

test("call lengths are formatted and bounded", () => {
  assert.equal(formatCallLength(0), "0:00");
  assert.equal(formatCallLength(65), "1:05");
  assert.equal(formatCallLength(3725), "1:02:05");
  assert.equal(formatCallLength(-5), "0:00");
  assert.equal(formatCallLength(NaN), "0:00");
  assert.equal(callSeconds(1000, 66_400), 65);
  assert.equal(callSeconds(5000, 1000), 0);
  assert.equal(callSeconds(0, 10 ** 12), 86_400);
});

test("the stored card is validated: bounds, a fixed reason and nothing else", () => {
  assert.deepEqual(parseVoiceChatEnded({ duration_seconds: 125, spoken_messages: 3, reason: "hang_up" }), { seconds: 125, spokenMessages: 3, reason: "hang_up" });
  assert.deepEqual(parseVoiceChatEnded({ duration_seconds: 0, reason: "connection" }), { seconds: 0, spokenMessages: 0, reason: "connection" });
  for (const bad of [{}, { duration_seconds: -1, reason: "hang_up" }, { duration_seconds: 86_401, reason: "hang_up" }, { duration_seconds: 1.5, reason: "hang_up" },
    { duration_seconds: "60", reason: "hang_up" }, { duration_seconds: 60, reason: "<img src=x onerror=alert(1)>" }, { duration_seconds: 60, reason: "approved" },
    { duration_seconds: 60, spoken_messages: -1, reason: "hang_up" }, { duration_seconds: 60, spoken_messages: 10_001, reason: "hang_up" }, { duration_seconds: 60 }]) {
    assert.equal(parseVoiceChatEnded(bad), null, JSON.stringify(bad));
  }
});

test("the conversation shows spoken messages and the card, and ignores a malformed card", () => {
  const event = (seq, type, data, turn_id = null) => ({ seq, type, thread_id: 1, turn_id, ts: "2026-12-02T10:00:00Z", data });
  let transcript = emptyTranscript();
  for (const e of [
    event(1, "turn.started", { prompt_text: "said aloud", spoken: true }, 1),
    event(2, "turn.completed", {}, 1),
    event(3, "turn.started", { prompt_text: "typed", spoken: "yes" }, 2),
    event(4, "turn.completed", {}, 2),
    event(5, "voice.chat.ended", { duration_seconds: 65, spoken_messages: 1, reason: "hang_up" }),
    event(6, "voice.chat.ended", { duration_seconds: 65, reason: "<script>" }),
  ]) transcript = applyEvent(transcript, e);
  const users = transcript.items.filter(item => item.kind === "user");
  assert.deepEqual(users.map(item => [item.text, item.spoken === true]), [["said aloud", true], ["typed", false]]);
  const cards = transcript.items.filter(item => item.kind === "voice_chat");
  assert.deepEqual(cards.map(({ key, seconds, spokenMessages, reason }) => ({ key, seconds, spokenMessages, reason })), [{ key: "e5", seconds: 65, spokenMessages: 1, reason: "hang_up" }]);
  assert.equal(transcript.lastSeq, 6);
  // The card is not something to wait for, and not something to read aloud.
  assert.equal(waitingForOwner(transcript.items), false);
});

test("every voice chat string exists in English and Hebrew, without emojis", () => {
  const english = Object.keys(voiceChatMessages);
  assert.deepEqual(Object.keys(voiceChatHebrew).sort(), [...english].sort(), "every string has Hebrew");
  for (const key of english) {
    assert.ok(voiceChatMessages[key].trim() && voiceChatHebrew[key].trim(), key);
    assert.equal(translate("en", key), voiceChatMessages[key]);
    assert.equal(translate("he", key), voiceChatHebrew[key]);
    // A language without its own text falls back to English.
    assert.equal(translate("fr", key), voiceChatMessages[key]);
    const placeholders = text => (text.match(/\{\w+\}/g) ?? []).sort();
    assert.deepEqual(placeholders(voiceChatHebrew[key]), placeholders(voiceChatMessages[key]), key);
  }
  for (const text of [...Object.values(voiceChatMessages), ...Object.values(voiceChatHebrew)]) {
    assert.ok(!/\p{Extended_Pictographic}/u.test(text), text);
    assert.ok(!text.includes("—"), text);
  }
  assert.equal(translate("en", "voiceChat.approvalPhrase"), "I need your approval on screen.");
});
