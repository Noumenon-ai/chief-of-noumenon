// The device side of a voice chat (docs/EVERYDAY.md): the microphone, the level it hears, the
// recording of one utterance, its transcription, and the device's own voice. The rules it
// follows are the pure ones in lib/voice-chat.ts and lib/voice-speech.ts; this file only
// carries out their effects with browser APIs.
//
// Audio: an utterance is posted to the same local transcription route as the microphone button
// (POST /voice/transcribe) and dropped; a recording that is not an utterance never leaves the
// page. Speech: only a voice the browser reports as on this device is ever used.
import { ApiError, request } from "@/lib/api";
import type { Transcript } from "@/lib/transcript";
import {
  callSeconds, callStep, createVoiceActivityDetector, initialCall, isEchoOfSpeech, maySpeakReply, micMode, RECONNECT_GRACE_MS, rmsLevel,
  type CallEffect, type CallEndReason, type CallEvent, type CallState, type VoiceActivityDetector,
} from "@/lib/voice-chat";
import { voiceChatMessages } from "@/lib/locales/voice-chat";
import { createSentenceStream, pickLocalVoice, preferredVoice, speechLanguage, speechSource, type SpeechPreferences } from "@/lib/voice-speech";

export type VoiceChatSummary = {
  // False when the microphone never opened: there was no call, only a reason.
  started: boolean;
  seconds: number;
  spokenMessages: number;
  reason: CallEndReason;
  // A plain sentence for a call that could not start.
  message: string | null;
};

// What the page knows now; read each time it is needed, so it is never stale.
export type VoiceCallContext = {
  t: (key: string, params?: Record<string, string | number>) => string;
  locale: string;
  // The transcription language: "auto" or one the server allows.
  language: string;
  preferences: SpeechPreferences;
  // Sends one spoken message through the conversation's ordinary send path.
  send: (text: string) => Promise<void>;
};

type Recording = { recorder: MediaRecorder; chunks: Blob[]; startedAt: number; keep: { generation: number; bargeIn: boolean } | null };
type Devices = {
  stream: MediaStream;
  context: AudioContext;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  vad: VoiceActivityDetector;
  timer: ReturnType<typeof setInterval>;
  recording: Recording | null;
};

const FRAME_MS = 50;
// While nothing is said the recording is restarted this often, so an utterance never carries
// more than a few seconds of the room before it. Nothing of a dropped recording is kept.
const IDLE_RECORDING_MS = 6000;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export function speechSynthesizer(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined" ? window.speechSynthesis : null;
}

export function createVoiceCall(options: {
  context: () => VoiceCallContext;
  onState: (state: CallState) => void;
  onNotice: (text: string | null) => void;
  // The language of the reply being read, for the voice choice and the "no voice" note.
  onReplyLanguage: (code: string) => void;
  // The microphone level, 0 to 1, for the meter.
  onLevel: (level: number) => void;
  onEnd: (summary: VoiceChatSummary) => void;
}) {
  let state: CallState = initialCall();
  let devices: Devices | null = null;
  let startedAt: number | null = null;
  let finished = false;
  let cancelled = false;
  let failure: string | null = null;
  let lastBargeIn = false;
  let uploads: Promise<void> = Promise.resolve();
  const abort = new AbortController();
  const timers: { reconnect?: ReturnType<typeof setTimeout>; retry?: ReturnType<typeof setTimeout>; reply?: ReturnType<typeof setTimeout> } = {};
  const speech: { token: number; pending: number; recent: string[] } = { token: 0, pending: 0, recent: [] };
  let feed: { baseline: number; done: Set<string>; stream: ReturnType<typeof createSentenceStream> } | null = null;

  function dispatch(event: CallEvent) {
    const step = callStep(state, event);
    if (step.state !== state) {
      state = step.state;
      options.onState(state);
    }
    for (const effect of step.effects) run(effect);
  }

  // --- recording and transcription ------------------------------------------------------------

  function stopRecording(keep: Recording["keep"]) {
    const current = devices?.recording;
    if (!devices || !current) return;
    devices.recording = null;
    current.keep = keep;
    if (current.recorder.state !== "inactive") current.recorder.stop();
  }

  function startRecording() {
    if (!devices || devices.recording) return;
    try {
      const recorder = new MediaRecorder(devices.stream);
      const recording: Recording = { recorder, chunks: [], startedAt: performance.now(), keep: null };
      recorder.ondataavailable = event => { if (event.data.size) recording.chunks.push(event.data); };
      recorder.onstop = () => {
        // A recording that is not an utterance is dropped here and never leaves the page.
        const keep = recording.keep;
        const audio = keep ? new Blob(recording.chunks, { type: recorder.mimeType }) : null;
        recording.chunks.length = 0;
        if (keep && audio) transcribe(audio, keep.generation, keep.bargeIn);
      };
      recorder.onerror = () => dispatch({ type: "end", reason: "microphone" });
      recorder.start();
      devices.recording = recording;
    } catch {
      dispatch({ type: "end", reason: "microphone" });
    }
  }

  function transcribe(audio: Blob, generation: number, bargeIn: boolean) {
    uploads = uploads.then(async () => {
      if (abort.signal.aborted) return;
      if (audio.size === 0 || audio.size > MAX_UPLOAD_BYTES) { dispatch({ type: "transcribe_failed", generation }); return; }
      try {
        const result = await request<{ text: string }>(`/voice/transcribe?language=${encodeURIComponent(options.context().language)}`, {
          method: "POST", body: audio, headers: { "Content-Type": audio.type || "application/octet-stream" }, signal: abort.signal,
        });
        if (abort.signal.aborted) return;
        // The bot's own voice coming back through the microphone is not a message.
        const text = bargeIn && isEchoOfSpeech(result.text, speech.recent) ? "" : result.text;
        options.onNotice(null);
        dispatch({ type: "transcript", generation, text });
      } catch (error) {
        if (abort.signal.aborted) return;
        dispatch({ type: "transcribe_failed", generation });
        // "Could not hear speech" is the server's word for silence: nothing to say about it.
        if (error instanceof ApiError && error.status === 422 && /could not hear speech/i.test(error.message)) return;
        options.onNotice(error instanceof ApiError && error.message ? error.message : options.context().t("voiceChat.notice.transcribe"));
      }
    });
  }

  // --- the device's voice ---------------------------------------------------------------------

  // Speaks one sentence with a voice of this device, or not at all.
  function say(text: string, language: string) {
    const engine = speechSynthesizer();
    if (!engine) return;
    const { preferences } = options.context();
    const voice = pickLocalVoice(engine.getVoices(), language, preferredVoice(preferences, language));
    if (!voice || voice.localService !== true) return;
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice;
    words.lang = voice.lang;
    words.rate = preferences.rate;
    const token = speech.token;
    const done = () => {
      if (token !== speech.token) return;
      speech.pending = Math.max(0, speech.pending - 1);
      if (speech.pending === 0) dispatch({ type: "speech", speaking: false });
    };
    words.onend = done;
    words.onerror = done;
    speech.pending += 1;
    speech.recent = [...speech.recent, text].slice(-12);
    engine.speak(words);
    dispatch({ type: "speech", speaking: true });
  }

  function stopSpeech() {
    speech.token += 1;
    speech.pending = 0;
    try { speechSynthesizer()?.cancel(); } catch { /* Nothing was playing. */ }
    dispatch({ type: "speech", speaking: false });
  }

  // --- the call -------------------------------------------------------------------------------

  function teardown() {
    const device = devices;
    devices = null;
    abort.abort();
    clearTimeout(timers.reconnect);
    clearTimeout(timers.retry);
    clearTimeout(timers.reply);
    if (!device) return;
    clearInterval(device.timer);
    const current = device.recording;
    device.recording = null;
    if (current && current.recorder.state !== "inactive") { current.keep = null; current.recorder.stop(); }
    device.stream.getTracks().forEach(track => track.stop());
    void device.context.close().catch(() => { /* Already closed. */ });
  }

  function finish(reason: CallEndReason) {
    if (finished) return;
    finished = true;
    cancelled = true;
    const began = startedAt;
    teardown();
    options.onEnd({
      started: began !== null,
      seconds: began === null ? 0 : callSeconds(began, Date.now()),
      spokenMessages: state.spokenMessages,
      reason,
      message: failure,
    });
  }

  function run(effect: CallEffect) {
    switch (effect.type) {
      case "stop_speech": stopSpeech(); break;
      case "discard_audio": stopRecording(null); break;
      case "transcribe": stopRecording({ generation: effect.generation, bargeIn: lastBargeIn }); break;
      case "send":
        options.context().send(effect.text).then(
          () => dispatch({ type: "sent" }),
          (error: unknown) => {
            const running = error instanceof ApiError && error.code === "turn_running";
            dispatch({ type: "send_failed", text: effect.text, retry: running });
            const { t } = options.context();
            if (!running && !finished) options.onNotice(error instanceof ApiError && error.message ? t("voiceChat.notice.send", { reason: error.message }) : t("voiceChat.notice.sendPlain"));
          },
        );
        break;
      case "retry_later":
        clearTimeout(timers.retry);
        timers.retry = setTimeout(() => dispatch({ type: "retry" }), 1500);
        break;
      case "await_reply":
        clearTimeout(timers.reply);
        timers.reply = setTimeout(() => dispatch({ type: "reply_timeout" }), 5000);
        break;
      case "say_waiting_phrase": {
        const { t, locale } = options.context();
        const phrase = t("voiceChat.approvalPhrase");
        say(phrase, phrase === voiceChatMessages["voiceChat.approvalPhrase"] ? "en" : speechLanguage(phrase, locale));
        break;
      }
      case "start_reconnect_timer":
        clearTimeout(timers.reconnect);
        timers.reconnect = setTimeout(() => dispatch({ type: "reconnect_timeout" }), RECONNECT_GRACE_MS);
        break;
      case "clear_reconnect_timer": clearTimeout(timers.reconnect); break;
      case "end": finish(effect.reason); break;
    }
  }

  function tick() {
    const device = devices;
    if (!device) return;
    device.analyser.getFloatTimeDomainData(device.samples);
    const level = rmsLevel(device.samples);
    const now = performance.now();
    const mode = micMode(state);
    if (mode === "off") stopRecording(null);
    else startRecording();
    for (const event of device.vad.push(level, now, mode)) {
      switch (event.type) {
        // Whatever was recorded before a possible interruption is the bot's own voice.
        case "candidate": if (event.guarded) { stopRecording(null); startRecording(); } break;
        case "guard_end": stopRecording(null); startRecording(); break;
        case "speech_start": dispatch({ type: "speech_start", bargeIn: event.bargeIn }); break;
        case "utterance":
          lastBargeIn = event.bargeIn;
          dispatch({ type: "utterance" });
          break;
        case "discard":
          dispatch({ type: "utterance_dropped" });
          stopRecording(null);
          break;
      }
    }
    if (devices?.recording && device.vad.idle() && now - devices.recording.startedAt > IDLE_RECORDING_MS) { stopRecording(null); startRecording(); }
    options.onLevel(mode === "off" ? 0 : Math.min(1, level / 0.25));
  }

  return {
    dispatch,
    // Opens the microphone and starts listening. A refusal ends the call with a plain reason.
    async begin() {
      dispatch({ type: "start" });
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const context = new AudioContextClass();
        if (context.state === "suspended") await context.resume().catch(() => { /* It resumes with the next gesture. */ });
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyser);
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); void context.close(); return; }
        for (const track of stream.getAudioTracks()) track.addEventListener("ended", () => dispatch({ type: "end", reason: "microphone" }));
        devices = {
          stream, context, analyser, samples: new Float32Array(analyser.fftSize), vad: createVoiceActivityDetector(),
          timer: setInterval(tick, FRAME_MS), recording: null,
        };
        startedAt = Date.now();
        dispatch({ type: "started" });
      } catch (error) {
        if (cancelled) return;
        failure = options.context().t(error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name)
          ? "voiceChat.failed.denied" : "voiceChat.failed.open");
        dispatch({ type: "end", reason: "microphone" });
      }
    },
    // Mute is real: the track itself stops carrying sound.
    setMuted(muted: boolean) {
      dispatch({ type: "mute", muted });
      devices?.stream.getAudioTracks().forEach(track => { track.enabled = !muted; });
    },
    // Reads replies written after the call began, sentence by sentence as they arrive. Only a
    // bot's own message is a source: no receipt, tool output or card ever reaches the voice.
    hear(transcript: Transcript) {
      if (state.status !== "active") return;
      feed ??= { baseline: transcript.lastSeq, done: new Set(), stream: createSentenceStream((transcript.typing ?? "").length) };
      const current = feed;
      const speak = (text: string, sentences: string[]) => {
        if (sentences.length === 0) return;
        const code = speechLanguage(text, options.context().locale);
        options.onReplyLanguage(code);
        if (!maySpeakReply(state)) return;
        for (const sentence of sentences) say(sentence, code);
      };
      for (const item of transcript.items) {
        const text = speechSource(item);
        if (text === null || current.done.has(item.key) || !(Number(item.key.slice(1)) > current.baseline)) continue;
        current.done.add(item.key);
        speak(text, current.stream.push(text, true));
        current.stream.reset();
      }
      if (transcript.typing) speak(transcript.typing, current.stream.push(transcript.typing, false));
      else current.stream.reset();
    },
    startedAt: () => startedAt,
    // The page is going away or showing another conversation.
    leave() {
      cancelled = true;
      dispatch({ type: "end", reason: "left" });
      finish("left");
    },
  };
}

export type VoiceCall = ReturnType<typeof createVoiceCall>;
