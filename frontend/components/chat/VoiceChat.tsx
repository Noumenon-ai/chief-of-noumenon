"use client";

import { MessagesSquare, Mic, MicOff, PhoneOff, SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { Transcript } from "@/lib/transcript";
import { useLocale, useT } from "@/lib/use-i18n";
import { callPhase, callSeconds, formatCallLength, initialCall, micMode, RECONNECT_NOTICE_MS, type CallState } from "@/lib/voice-chat";
import { voiceLanguageName } from "@/lib/voice-language";
import {
  loadSpeechPreferences, localVoices, pickLocalVoice, preferredVoice, saveSpeechPreferences, SPEECH_RATES, speechLanguage, withVoice,
  type SpeechPreferences,
} from "@/lib/voice-speech";
import { createVoiceCall, speechSynthesizer, type VoiceCall, type VoiceCallContext, type VoiceChatSummary } from "./voice-call";

export type { VoiceChatSummary };

// The call bar that replaces the composer during a voice chat. It mounts when a call starts,
// and unmounting (another bot, team or page) hangs up. Escape hangs up too. Nothing here can
// answer an approval or a card: those stay on screen, and the call waits for them.
export function VoiceChat({ botName, language, transcript, busy, waiting, connection, opens, send, onEnd }: {
  botName: string;
  // The transcription language: "auto" or one the server allows.
  language: string;
  transcript: Transcript;
  // The bot is working on an answer.
  busy: boolean;
  // Something is waiting for the owner on screen.
  waiting: boolean;
  connection: "idle" | "connecting" | "live" | "reconnecting" | "failed";
  // How many times the conversation's stream has opened: each opening proves the server is there.
  opens: number;
  // Sends one spoken message through the conversation's ordinary send path.
  send: (text: string) => Promise<void>;
  onEnd: (summary: VoiceChatSummary) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const optionsId = useId();
  const [view, setView] = useState<CallState>(initialCall);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [preferences, setPreferences] = useState<SpeechPreferences>(() => loadSpeechPreferences());
  const [voices, setVoices] = useState<{ ready: boolean; list: SpeechSynthesisVoice[] }>({ ready: false, list: [] });
  const [replyLanguage, setReplyLanguage] = useState(() => speechLanguage("", locale));
  const context = useRef<VoiceCallContext & { onEnd: (summary: VoiceChatSummary) => void }>({ t, locale, language, preferences, send, onEnd });
  useEffect(() => { context.current = { t, locale, language, preferences, send, onEnd }; });
  const call = useRef<VoiceCall | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const hangUpButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Development mounts a component twice: the second mount keeps the call the first began.
    if (leaving.current !== null) {
      clearTimeout(leaving.current);
      leaving.current = null;
    } else {
      const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const created = createVoiceCall({
        context: () => context.current,
        onState: setView,
        onNotice: setNotice,
        onReplyLanguage: setReplyLanguage,
        // The meter is drawn without rendering; with reduced motion it does not move at all.
        onLevel: level => { if (!still) meter.current?.style.setProperty("--voice-level", level.toFixed(2)); },
        onEnd: summary => context.current.onEnd(summary),
      });
      call.current = created;
      void created.begin();
    }
    hangUpButton.current?.focus();
    return () => {
      leaving.current = setTimeout(() => {
        leaving.current = null;
        call.current?.leave();
        call.current = null;
      }, 0);
    };
  }, []);

  // What the conversation tells the call.
  useEffect(() => { call.current?.dispatch({ type: "bot", busy }); }, [busy]);
  useEffect(() => { call.current?.dispatch({ type: "waiting", waiting }); }, [waiting]);
  useEffect(() => {
    if (connection === "failed") { call.current?.dispatch({ type: "end", reason: "connection" }); return; }
    const reachable = () => (connection === "live" || connection === "idle") && navigator.onLine !== false;
    // The stream just opened, even if it has closed again since: the server answered.
    if (reachable() || (opens > 0 && navigator.onLine !== false)) call.current?.dispatch({ type: "connection", online: true });
    // A stream that reconnects at once is not worth a word; one that stays away is.
    const timer = reachable() ? null : setTimeout(() => call.current?.dispatch({ type: "connection", online: false }), navigator.onLine === false ? 0 : RECONNECT_NOTICE_MS);
    const changed = () => call.current?.dispatch({ type: "connection", online: reachable() });
    window.addEventListener("online", changed);
    window.addEventListener("offline", changed);
    return () => {
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener("online", changed);
      window.removeEventListener("offline", changed);
    };
  }, [connection, opens]);

  const active = view.status === "active";
  useEffect(() => { if (active) call.current?.hear(transcript); }, [active, transcript]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const began = call.current?.startedAt() ?? null;
      if (began !== null) setSeconds(callSeconds(began, Date.now()));
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  useEffect(() => {
    const engine = speechSynthesizer();
    if (!engine) return;
    const read = () => {
      const list = engine.getVoices();
      setVoices(previous => (list.length > 0 || previous.ready ? { ready: true, list } : previous));
    };
    // Some browsers fill the list a moment later, and some never announce it.
    const first = setTimeout(read, 0);
    const settle = setTimeout(() => setVoices({ ready: true, list: engine.getVoices() }), 1000);
    engine.addEventListener?.("voiceschanged", read);
    return () => { clearTimeout(first); clearTimeout(settle); engine.removeEventListener?.("voiceschanged", read); };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"], dialog[open]')) return;
      event.preventDefault();
      call.current?.dispatch({ type: "hang_up" });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const phase = callPhase(view);
  const stateLabel = t(`voiceChat.state.${phase === "idle" || phase === "ended" ? "starting" : phase}`);
  const fitting = localVoices(voices.list, replyLanguage);
  const chosen = pickLocalVoice(voices.list, replyLanguage, preferredVoice(preferences, replyLanguage));
  const languageName = voiceLanguageName(replyLanguage);
  const silent = voices.ready && chosen === null;
  const change = (next: SpeechPreferences) => { setPreferences(next); saveSpeechPreferences(next); };
  const showTranscript = () => {
    const log = document.getElementById("conversation-log");
    if (!log) return;
    (log.lastElementChild ?? log).scrollIntoView({ block: "end" });
    log.focus({ preventScroll: true });
  };
  const muteLabel = t(view.muted ? "voiceChat.unmute" : "voiceChat.mute");
  const action = "voice-call-action";

  return (
    <div className="chat-composer shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-6">
      <section className="voice-call mx-auto max-w-3xl border border-line bg-raised p-2 shadow-sm" aria-label={t("voiceChat.label", { name: botName })} data-phase={phase} data-testid="voice-call">
        <div className="voice-call-row">
          <div className="voice-call-status">
            <span ref={meter} className="voice-meter" data-hearing={view.hearing || undefined} data-off={micMode(view) === "off" || undefined} role="img" aria-label={t("voiceChat.level")}>
              <i /><i /><i /><i /><i />
            </span>
            <p role="status" aria-live="polite" className="voice-call-state" data-testid="voice-call-state">{stateLabel}</p>
            <time className="voice-call-time" aria-label={t("voiceChat.elapsed", { time: formatCallLength(seconds) })} data-testid="voice-call-time">{formatCallLength(seconds)}</time>
          </div>
          <div className="voice-call-actions">
            <button type="button" className={action} aria-pressed={view.muted} aria-label={muteLabel} title={muteLabel} onClick={() => call.current?.setMuted(!view.muted)}>
              {view.muted ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
              <span>{muteLabel}</span>
            </button>
            <button type="button" className={action} aria-label={t("voiceChat.transcript")} title={t("voiceChat.transcript")} onClick={showTranscript}>
              <MessagesSquare size={18} aria-hidden="true" /><span>{t("voiceChat.transcript")}</span>
            </button>
            <button type="button" className={action} aria-expanded={optionsOpen} aria-controls={optionsId} aria-label={t("voiceChat.options")} title={t("voiceChat.options")} onClick={() => setOptionsOpen(open => !open)}>
              <SlidersHorizontal size={18} aria-hidden="true" /><span>{t("voiceChat.options")}</span>
            </button>
            <button ref={hangUpButton} type="button" className={cn(action, "voice-call-hangup")} aria-label={t("voiceChat.hangUp")} title={t("voiceChat.hangUp")} onClick={() => call.current?.dispatch({ type: "hang_up" })}>
              <PhoneOff size={18} aria-hidden="true" /><span>{t("voiceChat.hangUp")}</span>
            </button>
          </div>
        </div>
        {optionsOpen && (
          <div id={optionsId} className="voice-call-options">
            <label>
              <span>{t("voiceChat.voice", { language: languageName })}</span>
              <select value={chosen?.voiceURI ?? ""} disabled={fitting.length === 0} onChange={event => change(withVoice(preferences, replyLanguage, event.target.value))}>
                {fitting.length === 0 && <option value="">{t("voiceChat.noVoices")}</option>}
                {fitting.map(voice => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name}</option>)}
              </select>
            </label>
            <label>
              <span>{t("voiceChat.speed")}</span>
              <select value={String(preferences.rate)} onChange={event => change({ ...preferences, rate: Number(event.target.value) })}>
                {SPEECH_RATES.map(rate => <option key={rate} value={String(rate)}>{rate}×</option>)}
              </select>
            </label>
          </div>
        )}
        {phase === "paused" && <p className="voice-call-note" data-testid="voice-call-paused">{t("voiceChat.pausedHelp")}</p>}
        {silent && <p className="voice-call-note" role="status" data-testid="voice-call-silent">{t("voiceChat.noLocalVoice", { language: languageName })}</p>}
        {notice && <p className="voice-call-note" role="status" data-testid="voice-call-notice">{notice}</p>}
      </section>
    </div>
  );
}
