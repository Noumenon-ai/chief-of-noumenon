// A voice chat with one bot (docs/EVERYDAY.md): when the owner has finished a sentence, whose
// turn it is, and what may be sent. Pure: no React, no browser API and no network, so node
// tests can load it. The component (components/chat/VoiceChat.tsx) only carries out the
// effects this file returns.
//
// Safety: nothing here can answer an approval, a question or a connect card. The only thing a
// spoken sentence can become is the effect `send`, an ordinary message, and that effect is
// never produced while something is waiting for the owner.

// --- Hearing the end of a sentence ---------------------------------------------------------

// Levels are the root mean square of the microphone signal, 0 to 1. Times are milliseconds.
export const VAD_DEFAULTS = {
  // A frame at or above this level is speech (when the room is quiet).
  startLevel: 0.035,
  // Once speaking, a frame at or above this still counts as voice (lower, so a soft word end is kept).
  endLevel: 0.02,
  // The start level also stays this many times above the measured room noise, and the level
  // that still counts as voice stays `noiseEndRatio` times above it.
  noiseRatio: 2.5,
  noiseEndRatio: 1.5,
  // Speech must last this long before an utterance opens: a click or a cough is not one.
  startHoldMs: 150,
  // This much silence ends the utterance.
  silenceEndMs: 900,
  // An utterance with less voiced time than this is noise and is dropped.
  minSpeechMs: 300,
  // A longer utterance is cut and sent as it is.
  maxUtteranceMs: 60_000,
  // The echo guard, used while the bot's own speech is playing. The microphone is ignored
  // unless the level is at least `bargeInLevel` AND at least `bargeInEchoRatio` times the
  // echo measured from the speaker, for `bargeInHoldMs`. Nothing can interrupt during the
  // first `echoLearnMs` of speech, while the echo is measured, or for `echoTailMs` after it.
  bargeInLevel: 0.12,
  bargeInEchoRatio: 3,
  bargeInHoldMs: 250,
  echoLearnMs: 300,
  echoTailMs: 400,
} as const;

export type VadOptions = { [K in keyof typeof VAD_DEFAULTS]: number };

// "off": the microphone is ignored. "guarded": the bot is speaking, only a clear interruption
// counts. "open": listening.
export type MicMode = "off" | "guarded" | "open";

export type VadEvent =
  // Sound crossed the threshold; it is not yet known to be speech. `guarded`: during bot speech.
  | { type: "candidate"; at: number; guarded: boolean }
  // An utterance opened. `bargeIn`: it interrupted the bot's speech.
  | { type: "speech_start"; at: number; bargeIn: boolean }
  // An utterance closed: by silence, or because it reached the maximum length.
  | { type: "utterance"; startedAt: number; endedAt: number; voicedMs: number; bargeIn: boolean; reason: "silence" | "max" }
  // Sound that was not an utterance: too little voice, or the microphone was closed mid-word.
  | { type: "discard"; reason: "too_short" | "closed" }
  // The echo guard's tail has passed: what the microphone hears is the room again.
  | { type: "guard_end"; at: number };

export function createVoiceActivityDetector(overrides: Partial<VadOptions> = {}) {
  const o: VadOptions = { ...VAD_DEFAULTS, ...overrides };
  let phase: "silence" | "candidate" | "speech" = "silence";
  let last: number | null = null;
  let candidateSince = 0;
  let candidateGuarded = false;
  let startedAt = 0;
  let lastVoiceAt = 0;
  let voicedMs = 0;
  let bargeIn = false;
  let noise = 0;
  let echo = 0;
  let guardStartedAt: number | null = null;
  let guardUntil: number | null = null;

  const startThreshold = (guarded: boolean) =>
    guarded ? Math.max(o.bargeInLevel, echo * o.bargeInEchoRatio) : Math.max(o.startLevel, noise * o.noiseRatio);
  const voiceThreshold = () => Math.max(o.endLevel, noise * o.noiseEndRatio);

  return {
    // The level a sound must reach right now to count, for the meter.
    threshold(mode: MicMode): number {
      return phase === "speech" ? voiceThreshold() : startThreshold(mode === "guarded" || guardUntil !== null);
    },
    hearing(): boolean { return phase === "speech"; },
    // Nothing is being heard, not even the possible start of a word.
    idle(): boolean { return phase === "silence"; },
    push(rawLevel: number, now: number, mode: MicMode): VadEvent[] {
      const level = Number.isFinite(rawLevel) ? Math.min(1, Math.max(0, rawLevel)) : 0;
      // A stalled timer (a hidden tab) must not count as seconds of voice.
      const dt = last === null ? 0 : Math.min(250, Math.max(0, now - last));
      last = now;
      const events: VadEvent[] = [];
      if (mode === "off") {
        if (phase !== "silence") events.push({ type: "discard", reason: "closed" });
        phase = "silence";
        guardStartedAt = guardUntil = null;
        return events;
      }
      if (mode === "guarded") {
        if (guardStartedAt === null) guardStartedAt = now;
        guardUntil = now + o.echoTailMs;
      } else {
        guardStartedAt = null;
        if (guardUntil !== null && now >= guardUntil) {
          guardUntil = null;
          if (phase !== "speech") events.push({ type: "guard_end", at: now });
        }
      }
      const guarded = mode === "guarded" || guardUntil !== null;

      if (phase === "speech") {
        if (level >= voiceThreshold()) { lastVoiceAt = now; voicedMs += dt; }
        const silent = now - lastVoiceAt >= o.silenceEndMs;
        const tooLong = now - startedAt >= o.maxUtteranceMs;
        if (silent || tooLong) {
          phase = "silence";
          if (voicedMs >= o.minSpeechMs) events.push({ type: "utterance", startedAt, endedAt: now, voicedMs, bargeIn, reason: silent ? "silence" : "max" });
          else events.push({ type: "discard", reason: "too_short" });
        }
        return events;
      }

      // While the echo is being measured nothing can interrupt.
      const learning = mode === "guarded" && guardStartedAt !== null && now - guardStartedAt < o.echoLearnMs;
      if (!learning && level >= startThreshold(guarded)) {
        if (phase === "silence") {
          phase = "candidate";
          candidateSince = now;
          candidateGuarded = guarded;
          events.push({ type: "candidate", at: now, guarded });
        }
        if (now - candidateSince >= (candidateGuarded ? o.bargeInHoldMs : o.startHoldMs)) {
          phase = "speech";
          startedAt = candidateSince;
          lastVoiceAt = now;
          voicedMs = now - candidateSince;
          bargeIn = candidateGuarded;
          events.push({ type: "speech_start", at: candidateSince, bargeIn });
        }
        return events;
      }
      phase = "silence";
      if (guarded) {
        // What the microphone hears of the speaker: rises at once, falls slowly.
        echo = level > echo ? echo + (level - echo) * 0.5 : echo + (level - echo) * 0.05;
      } else {
        // The room's steady noise, followed slowly and never taken to be louder than a clear voice.
        noise += (Math.min(level, o.bargeInLevel) - noise) * 0.05;
      }
      return events;
    },
    reset() {
      phase = "silence";
      last = guardStartedAt = guardUntil = null;
    },
  };
}

export type VoiceActivityDetector = ReturnType<typeof createVoiceActivityDetector>;

// The level of one block of samples (-1 to 1), as the detector expects it.
export function rmsLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

// --- What was said ---------------------------------------------------------------------------

export const MAX_SPOKEN_CHARS = 8000;

// The text of one utterance as it will be sent, or "" when there is nothing to send: silence,
// punctuation, or a transcriber's note about noise such as [BLANK_AUDIO] or (music).
export function cleanTranscript(text: unknown): string {
  if (typeof text !== "string") return "";
  const words = text
    .replace(/[\p{Cc}\p{Cf}]+/gu, " ")
    .replace(/\[[^\]]{0,40}\]|\([^)]{0,40}\)|\*[^*]{0,40}\*/g, " ")
    .replace(/[♪♫]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(words)) return "";
  // A lone filler sound picked up from the room ("Oh", "um") is not a message worth a turn.
  if (FILLERS.has(words.toLowerCase().replace(/[^\p{L}]/gu, ""))) return "";
  return words.slice(0, MAX_SPOKEN_CHARS);
}

// Sounds people make without meaning to say anything. One of these alone is dropped; inside a
// sentence it stays. Words that can be an answer ("yes", "no", "ok") are deliberately not here.
const FILLERS = new Set(["oh", "ooh", "uh", "uhh", "um", "umm", "hm", "hmm", "mm", "mmm", "ah", "ahh", "eh", "er", "erm", "huh", "אה", "אהה", "אמ", "אממ", "המ", "הממ", "אוי"]);

function wordsOf(text: string): string[] {
  return text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
}

// True when what the microphone "heard" is the bot's own speech coming back. It applies to an
// utterance that interrupted the bot: either the words are a run of what was just spoken, or
// (four words or more) at least four in five of them were just spoken.
export function isEchoOfSpeech(transcript: string, spoken: readonly string[]): boolean {
  const heard = wordsOf(transcript);
  const said = wordsOf(spoken.join(" "));
  if (heard.length === 0 || said.length === 0) return false;
  if (` ${said.join(" ")} `.includes(` ${heard.join(" ")} `)) return true;
  if (heard.length < 4) return false;
  const known = new Set(said);
  return heard.filter(word => known.has(word)).length / heard.length >= 0.8;
}

// --- Whose turn it is ------------------------------------------------------------------------

export type CallEndReason = "hang_up" | "connection" | "microphone" | "left" | "error";
export const CALL_END_REASONS: readonly CallEndReason[] = ["hang_up", "connection", "microphone", "left", "error"];

// How long a dropped connection may take to come back before the call ends.
export const RECONNECT_GRACE_MS = 15_000;
// A connection must be gone this long before the call says "Reconnecting".
export const RECONNECT_NOTICE_MS = 2_000;

export type CallPhase = "idle" | "starting" | "listening" | "thinking" | "speaking" | "paused" | "muted" | "reconnecting" | "ended";

export type CallState = {
  status: "idle" | "starting" | "active" | "ended";
  endReason: CallEndReason | null;
  muted: boolean;
  online: boolean;
  // An approval, a question or a connect card is waiting for the owner on screen.
  waiting: boolean;
  waitingAnnounced: boolean;
  // The bot is working on an answer.
  botBusy: boolean;
  // The device is reading the answer aloud.
  speaking: boolean;
  // The rest of this answer stays silent: the owner interrupted it.
  speechCut: boolean;
  // The owner is in the middle of a sentence.
  hearing: boolean;
  transcribing: number;
  sending: boolean;
  // A message was sent and the bot has not visibly started on it yet.
  awaitingReply: boolean;
  // Words transcribed while the bot was busy, sent when it is free.
  held: string | null;
  // Raised whenever audio in flight must be forgotten; a transcript from an older generation is dropped.
  generation: number;
  spokenMessages: number;
};

export type CallEvent =
  | { type: "start" }
  | { type: "started" }
  | { type: "start_failed" }
  | { type: "hang_up" }
  | { type: "end"; reason: CallEndReason }
  | { type: "mute"; muted: boolean }
  | { type: "speech_start"; bargeIn: boolean }
  | { type: "utterance" }
  | { type: "utterance_dropped" }
  | { type: "transcript"; generation: number; text: string }
  | { type: "transcribe_failed"; generation: number }
  | { type: "sent" }
  | { type: "send_failed"; text: string; retry: boolean }
  | { type: "retry" }
  | { type: "reply_timeout" }
  | { type: "bot"; busy: boolean }
  | { type: "waiting"; waiting: boolean }
  | { type: "speech"; speaking: boolean }
  | { type: "connection"; online: boolean }
  | { type: "reconnect_timeout" };

// Everything a call can ask the device to do. There is no effect that answers anything.
export type CallEffect =
  | { type: "stop_speech" }
  | { type: "discard_audio" }
  | { type: "transcribe"; generation: number }
  | { type: "send"; text: string }
  | { type: "retry_later" }
  | { type: "await_reply" }
  | { type: "say_waiting_phrase" }
  | { type: "start_reconnect_timer" }
  | { type: "clear_reconnect_timer" }
  | { type: "end"; reason: CallEndReason };

export function initialCall(): CallState {
  return {
    status: "idle", endReason: null, muted: false, online: true, waiting: false, waitingAnnounced: false,
    botBusy: false, speaking: false, speechCut: false, hearing: false, transcribing: 0, sending: false,
    awaitingReply: false, held: null, generation: 0, spokenMessages: 0,
  };
}

export function callPhase(state: CallState): CallPhase {
  if (state.status !== "active") return state.status;
  if (!state.online) return "reconnecting";
  if (state.waiting) return "paused";
  if (state.speaking) return "speaking";
  if (state.hearing) return "listening";
  if (state.botBusy || state.awaitingReply || state.transcribing > 0 || state.sending || state.held !== null) return "thinking";
  return state.muted ? "muted" : "listening";
}

// What the microphone may be used for right now.
export function micMode(state: CallState): MicMode {
  if (state.status !== "active" || !state.online || state.waiting || state.muted) return "off";
  return state.speaking ? "guarded" : "open";
}

// Whether a reply may be read aloud right now.
export function maySpeakReply(state: CallState): boolean {
  return state.status === "active" && !state.waiting && !state.speechCut;
}

function end(state: CallState, reason: CallEndReason): { state: CallState; effects: CallEffect[] } {
  return {
    state: { ...state, status: "ended", endReason: reason, speaking: false, hearing: false, held: null, sending: false, awaitingReply: false, transcribing: 0, generation: state.generation + 1 },
    effects: [{ type: "stop_speech" }, { type: "discard_audio" }, { type: "clear_reconnect_timer" }, { type: "end", reason }],
  };
}

// Sends what is held as soon as the bot can take a message.
function flush(state: CallState, effects: CallEffect[]): { state: CallState; effects: CallEffect[] } {
  if (state.status !== "active" || state.held === null || state.botBusy || state.sending || state.waiting || !state.online) return { state, effects };
  return { state: { ...state, held: null, sending: true }, effects: [...effects, { type: "send", text: state.held }] };
}

export function callStep(state: CallState, event: CallEvent): { state: CallState; effects: CallEffect[] } {
  const same = { state, effects: [] as CallEffect[] };
  if (event.type === "start") return state.status === "idle" || state.status === "ended" ? { state: { ...initialCall(), status: "starting" }, effects: [] } : same;
  if (state.status === "idle" || state.status === "ended") return same;
  if (event.type === "hang_up") return end(state, "hang_up");
  if (event.type === "end") return end(state, event.reason);
  if (state.status === "starting") {
    if (event.type === "started") {
      // The call may open onto something already waiting, or onto a lost connection.
      const effects: CallEffect[] = [];
      if (state.waiting) effects.push({ type: "say_waiting_phrase" });
      if (!state.online) effects.push({ type: "start_reconnect_timer" });
      return { state: { ...state, status: "active", waitingAnnounced: state.waiting }, effects };
    }
    if (event.type === "start_failed") return { state: { ...initialCall() }, effects: [{ type: "discard_audio" }] };
    // What is already true when the call opens is kept, without acting on it yet.
    if (event.type === "bot") return { state: { ...state, botBusy: event.busy }, effects: [] };
    if (event.type === "connection") return { state: { ...state, online: event.online }, effects: [] };
    if (event.type === "waiting") return { state: { ...state, waiting: event.waiting }, effects: [] };
    if (event.type === "mute") return { state: { ...state, muted: event.muted }, effects: [] };
    return same;
  }

  switch (event.type) {
    case "started":
    case "start_failed":
      return same;
    case "mute":
      if (event.muted === state.muted) return same;
      return { state: { ...state, muted: event.muted, hearing: false }, effects: event.muted ? [{ type: "discard_audio" }] : [] };
    case "speech_start": {
      if (micMode(state) === "off") return { state, effects: [{ type: "discard_audio" }] };
      // Speaking over the bot stops it at once and keeps the rest of that answer silent.
      if (state.speaking || event.bargeIn) return { state: { ...state, hearing: true, speaking: false, speechCut: true }, effects: [{ type: "stop_speech" }] };
      return { state: { ...state, hearing: true }, effects: [] };
    }
    case "utterance_dropped":
      return { state: { ...state, hearing: false }, effects: [] };
    case "utterance":
      if (micMode(state) === "off") return { state: { ...state, hearing: false }, effects: [{ type: "discard_audio" }] };
      return { state: { ...state, hearing: false, transcribing: state.transcribing + 1 }, effects: [{ type: "transcribe", generation: state.generation }] };
    case "transcribe_failed":
      if (event.generation !== state.generation) return same;
      return { state: { ...state, transcribing: Math.max(0, state.transcribing - 1) }, effects: [] };
    case "transcript": {
      // Audio from before a pause, a mute or a drop is forgotten, whatever it said.
      if (event.generation !== state.generation) return same;
      const next = { ...state, transcribing: Math.max(0, state.transcribing - 1) };
      const text = cleanTranscript(event.text);
      if (!text || next.waiting) return { state: next, effects: [] };
      return flush({ ...next, held: next.held ? `${next.held} ${text}`.slice(0, MAX_SPOKEN_CHARS) : text }, []);
    }
    case "sent":
      return flush({ ...state, sending: false, awaitingReply: !state.botBusy, spokenMessages: state.spokenMessages + 1 }, state.botBusy ? [] : [{ type: "await_reply" }]);
    case "reply_timeout":
      return state.awaitingReply ? { state: { ...state, awaitingReply: false }, effects: [] } : same;
    case "send_failed": {
      const next = { ...state, sending: false };
      // The bot had started another answer: keep the words and try when it is free.
      if (!event.retry || next.waiting) return { state: next, effects: [] };
      const text = cleanTranscript(event.text);
      return { state: { ...next, held: text ? (next.held ? `${text} ${next.held}`.slice(0, MAX_SPOKEN_CHARS) : text) : next.held }, effects: [{ type: "retry_later" }] };
    }
    case "retry":
      return flush(state, []);
    case "bot":
      if (event.busy === state.botBusy) return same;
      // A new answer may be read aloud again.
      if (event.busy) return { state: { ...state, botBusy: true, awaitingReply: false, speechCut: false }, effects: [] };
      return flush({ ...state, botBusy: false, awaitingReply: false }, []);
    case "speech":
      if (event.speaking === state.speaking) return same;
      return { state: { ...state, speaking: event.speaking }, effects: [] };
    case "waiting": {
      if (event.waiting === state.waiting) return same;
      if (!event.waiting) return flush({ ...state, waiting: false, waitingAnnounced: false }, []);
      // Stop listening for commands, forget anything in flight, and say once that the screen needs the owner.
      const effects: CallEffect[] = [{ type: "stop_speech" }, { type: "discard_audio" }];
      if (!state.waitingAnnounced) effects.push({ type: "say_waiting_phrase" });
      return {
        state: { ...state, waiting: true, waitingAnnounced: true, held: null, hearing: false, speaking: false, transcribing: 0, generation: state.generation + 1 },
        effects,
      };
    }
    case "connection": {
      if (event.online === state.online) return same;
      if (event.online) return flush({ ...state, online: true }, [{ type: "clear_reconnect_timer" }]);
      return {
        state: { ...state, online: false, hearing: false, transcribing: 0, generation: state.generation + 1 },
        effects: [{ type: "discard_audio" }, { type: "start_reconnect_timer" }],
      };
    }
    case "reconnect_timeout":
      return state.online ? same : end(state, "connection");
    default:
      return same;
  }
}

// --- What is waiting for the owner -----------------------------------------------------------

type WaitingItem = { kind: string; status?: string; cardKind?: string; answer?: string | null };

// True while the owner has something to answer on screen: a pending approval (which includes a
// computer or browser-tab hand-off), or a question, connect or bot-test card the bot showed
// after the owner's last message. A voice chat pauses for as long as this is true.
export function waitingForOwner(items: readonly WaitingItem[]): boolean {
  if (items.some(item => item.kind === "approval" && item.status === "pending")) return true;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "user") return false;
    if (item.kind === "chat_card" && item.answer === null && ["question", "connect", "bot_test"].includes(item.cardKind ?? "")) return true;
  }
  return false;
}

// --- Whether a call can start here ------------------------------------------------------------

export type VoiceChatSupport = {
  secureContext: boolean;
  // getUserMedia, MediaRecorder and an audio context all exist.
  capture: boolean;
  // The server will transcribe a recording for this person (GET /local/status says so).
  transcription: boolean;
  // window.speechSynthesis exists.
  speech: boolean;
};

// Why a voice chat cannot start in this browser, as a message key, or null when it can.
export function voiceChatProblem(support: VoiceChatSupport): string | null {
  if (!support.secureContext) return "voiceChat.problem.secure";
  if (!support.capture) return "voiceChat.problem.capture";
  if (!support.transcription) return "voiceChat.problem.transcription";
  if (!support.speech) return "voiceChat.problem.speech";
  return null;
}

// --- The card ---------------------------------------------------------------------------------

export function callSeconds(startedAt: number, now: number): number {
  return Math.min(86_400, Math.max(0, Math.round((now - startedAt) / 1000)));
}

// 65 -> "1:05", 3725 -> "1:02:05".
export function formatCallLength(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

export type VoiceChatCard = { seconds: number; spokenMessages: number; reason: CallEndReason };

// A stored `voice.chat.ended` event as the card shows it, or null when it is malformed.
export function parseVoiceChatEnded(data: Record<string, unknown>): VoiceChatCard | null {
  const seconds = data.duration_seconds, spoken = data.spoken_messages ?? 0, reason = data.reason;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0 || seconds > 86_400) return null;
  if (typeof spoken !== "number" || !Number.isInteger(spoken) || spoken < 0 || spoken > 10_000) return null;
  if (typeof reason !== "string" || !CALL_END_REASONS.includes(reason as CallEndReason)) return null;
  return { seconds, spokenMessages: spoken, reason: reason as CallEndReason };
}
