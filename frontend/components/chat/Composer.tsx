"use client";

import { ArrowUp, AtSign, AudioLines, Link2, ListChecks, Paperclip, Plus, Save, Sparkles, Square, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { focusIdea, shouldFocusMessage } from "@/lib/first-ten-minutes";
import { cn } from "@/lib/cn";
import { isLongPaste, isSendKey, livePastes, removePaste } from "@/lib/composer";
import { loadDraft, saveDraft } from "@/lib/drafts";
import { useT } from "@/lib/use-i18n";
import { useMediaQuery } from "@/lib/use-media-query";
import { MAX_SKILLS_PER_MESSAGE, skillCompletions, type SkillSummary } from "@/lib/skills";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { PendingAttachments } from "./Attachments";
import { VoiceRecorder, type VoiceRecorderHandle } from "./VoiceRecorder";
import type { VoicePhase } from "@/lib/voice-session";
import { voiceChatProblem } from "@/lib/voice-chat";
import { loadVoiceLanguage, type VoiceSettings } from "@/lib/voice-language";
import { AppPicker } from "./AppPicker";

const MAX_HEIGHT_PX = 200;


// The message box: full-width text area with chips on top and action bar (paperclip, skills, Send/Stop) on the bottom.
// On a phone it is one row: "+", the text, the microphone and Send; the other tools open from "+".
// Enter sends, Shift+Enter adds a line, and Enter during IME composition does neither.
export function Composer({
  value,
  onChange,
  onSend,
  sending,
  blockedReason,
  blockedAction,
  error,
  running,
  workingMode = null,
  stopping,
  onStop,
  files = [],
  onAddFiles,
  onRemoveFile,
  attachNotice = null,
  focusRequested = false,
  onFocused,
  skills,
  chosenSkills = [],
  onToggleSkill,
  onSaveAsSkill,
  onAudioLink,
  onJob,
  onVoiceChat,
  draftKey = null,
  placeholderHint = null,
}: {
  // What the empty box says instead of the usual hint, such as "Message about <page>" beside an open page.
  placeholderHint?: string | null;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  // Why a message cannot be sent right now (a turn is running, the session is
  // broken, ...). Null when it can.
  blockedReason: string | null;
  // A way to clear the block, such as signing the engine in (shown while the box is blocked).
  blockedAction?: { label: string; onClick: () => void } | null;
  error: string | null;
  // An answer is being written: the button becomes Stop.
  running: boolean;
  // While running, text is steered into the live turn or queued for the next one.
  workingMode?: "steer" | "queue" | null;
  // Stop was pressed and the answer has not ended yet.
  stopping: boolean;
  onStop: () => void;
  // Files chosen for the next message (docs/EVERYDAY.md). Without onAddFiles
  // the composer offers no attachments.
  files?: File[];
  onAddFiles?: (files: File[]) => void;
  onRemoveFile?: (index: number) => void;
  // Why an attachment was refused or cannot be sent, if anything.
  attachNotice?: string | null;
  // New chat asks for the box to take focus; onFocused clears the request.
  focusRequested?: boolean;
  onFocused?: () => void;
  // The agent's skills. With onToggleSkill the box offers a picker and `/name` completion;
  // chosen ones are sent with the next message only. A skill never starts on its own.
  skills?: SkillSummary[];
  chosenSkills?: string[];
  onToggleSkill?: (name: string) => void;
  // Opens the skill editor seeded from this conversation. Sends and saves nothing.
  onSaveAsSkill?: () => void;
  onAudioLink?: () => void;
  onJob?: () => void;
  // Starts a voice chat with this conversation's bot (docs/EVERYDAY.md), given the transcription
  // language. Without it the composer offers none. Offered only while the box is empty and a
  // message could be sent.
  onVoiceChat?: (language: string) => void;
  // Identifies the conversation (its id, or "new"). With it the unsent text is kept per
  // conversation and put back when you return. Without it nothing is stored.
  draftKey?: string | null;
}) {
  const t = useT();
  const [appPickerOpen, setAppPickerOpen] = useState(false);
  const voice = useRef<VoiceRecorderHandle>(null);
  const [voiceState, setVoiceState] = useState<{ key: string | null; phase: VoicePhase }>({ key: draftKey, phase: "idle" });
  const voicePhase = voiceState.key === draftKey ? voiceState.phase : "idle";
  const pendingVoiceSend = useRef<{ key: string | null; text: string } | null>(null);
  // The one-row layout of a phone. It follows the screen, except in the middle of a recording: the
  // microphone is drawn in another place there, and moving it would end the recording.
  const narrow = useMediaQuery("(max-width: 720px)", false);
  const [phone, setPhone] = useState(narrow);
  if (phone !== narrow && voicePhase === "idle") setPhone(narrow);
  // The "+" sheet. An action runs after the sheet has closed and focus is back on "+", so a dialog
  // that the action opens returns focus there too.
  const [moreOpen, setMoreOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const afterMore = useRef<(() => void) | null>(null);
  const [languageHost, setLanguageHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (moreOpen || !afterMore.current) return;
    const timer = window.setTimeout(() => { const run = afterMore.current; afterMore.current = null; more.current?.focus(); run?.(); }, 0);
    return () => window.clearTimeout(timer);
  }, [moreOpen]);
  const fromMore = (run: () => void) => { afterMore.current = run; setMoreOpen(false); };
  // What the server allows for recording: undefined until it has answered, null when it refuses.
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings | null | undefined>(undefined);
  const [voiceChatNotice, setVoiceChatNotice] = useState<{ key: string | null; problem: string } | null>(null);
  const startVoiceChat = () => {
    // Said in a sentence, like the microphone, when this browser or sign-in cannot hold one.
    const problem = voiceChatProblem({
      secureContext: window.isSecureContext,
      capture: !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && (typeof AudioContext !== "undefined" || "webkitAudioContext" in window),
      transcription: voiceSettings !== null,
      speech: "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined",
    });
    setVoiceChatNotice(problem ? { key: draftKey, problem } : null);
    if (!problem) onVoiceChat?.(voiceSettings ? loadVoiceLanguage(voiceSettings) : "auto");
  };
  // Wait for the parent to render the final draft before invoking its send
  // callback, which reads that draft. Consume first, including in Strict Mode.
  useEffect(() => {
    const pending = pendingVoiceSend.current;
    if (!pending) return;
    if (pending.key !== draftKey || sending || (running && !workingMode) || blockedReason !== null) {
      pendingVoiceSend.current = null;
    } else if (pending.text === value) {
      pendingVoiceSend.current = null;
      onSend();
    }
  }, [value, draftKey, sending, running, blockedReason, onSend, voicePhase, workingMode]);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const menuId = useId();
  // Long pasted blocks show as a chip; the text stays in the box so Send still includes it.
  const [pasted, setPasted] = useState<{ key: string | null; list: string[] }>({ key: draftKey, list: [] });
  const chips = pasted.key === draftKey ? livePastes(value, pasted.list) : [];
  const setPastes = (update: (all: string[]) => string[]) => setPasted({ key: draftKey, list: update(pasted.key === draftKey ? pasted.list : []) });
  // Drafts: put the saved text back when the conversation changes, then keep saving edits.
  // `restored` stops the old text being written under the new key before it is swapped.
  const restored = useRef<string | null>(null);
  useEffect(() => {
    restored.current = draftKey;
    const saved = loadDraft(draftKey);
    if (draftKey && saved) onChange(saved);
    // Only a change of conversation restores; later edits flow through `value`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  useEffect(() => {
    if (draftKey && restored.current === draftKey) saveDraft(draftKey, value);
  }, [draftKey, value]);
  const [menu, setMenu] = useState({ context: "", index: 0, dismissed: false });
  const enabledSkills = (skills ?? []).filter((s) => s.enabled);
  const completions = onToggleSkill ? skillCompletions(value, enabledSkills, chosenSkills) : [];
  // A changed query or available list starts at the first result, even after Escape.
  const menuContext = JSON.stringify([value, completions.map((s) => s.name)]);
  const activeIndex = menu.context === menuContext ? Math.min(menu.index, Math.max(0, completions.length - 1)) : 0;
  const slashOpen = voicePhase === "idle" && focused && !sending && !running && !pickerOpen && !!onToggleSkill && /^\/[a-z0-9-]*$/.test(value)
    && !(menu.context === menuContext && menu.dismissed);
  const activeOption = slashOpen && completions.length > 0 ? `${menuId}-${activeIndex}` : undefined;
  const dismissMenu = () => setMenu({ context: menuContext, index: activeIndex, dismissed: true });
  const pick = (name: string) => {
    if (sending || running || (!chosenSkills.includes(name) && chosenSkills.length >= MAX_SKILLS_PER_MESSAGE)) return;
    onToggleSkill?.(name);
    onChange("");
    box.current?.focus();
  };

  useEffect(() => {
    if (!focusRequested) return;
    if (box.current) focusIdea(box.current);
    onFocused?.();
  }, [focusRequested, onFocused]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const field = active instanceof HTMLElement && (active.isContentEditable || !!active.closest('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])'));
      if (!shouldFocusMessage(event, field, !!document.querySelector('[role="dialog"], [role="menu"], dialog[open]'))) return;
      if (!box.current || box.current.disabled || box.current.readOnly) return;
      event.preventDefault();
      box.current.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Placeholder changes and narrower panels can wrap onto another line too.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const resize = () => {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
    };
    resize();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, blockedReason, t]);

  const canSend = !sending && (!running || workingMode !== null) && blockedReason === null && (voicePhase === "recording" || (voicePhase === "idle" && value.trim() !== ""));
  const send = () => {
    if (!canSend) return;
    if (voicePhase === "recording") voice.current?.stopAndSend();
    else onSend();
  };
  const carriesFiles = (types: readonly string[]) => types.includes("Files");
  const offerVoiceChat = !!onVoiceChat && value.trim() === "" && files.length === 0 && chosenSkills.length === 0
    && voicePhase === "idle" && !sending && !running && blockedReason === null;

  const recorder = (
    <VoiceRecorder key={draftKey} ref={voice} draft={value} disabled={sending} languageHost={phone ? languageHost : undefined}
      onDraft={onChange} onPhase={phase => setVoiceState({ key: draftKey, phase })} onSettings={setVoiceSettings}
      onFinal={(text, send) => {
        if (send) pendingVoiceSend.current = { key: draftKey, text };
        onChange(text);
      }} />
  );
  const fileInput = onAddFiles && (
    <input
      ref={picker}
      type="file"
      multiple
      hidden
      aria-hidden
      tabIndex={-1}
      accept=".pdf,.docx,.doc,.xlsx,.xls,.pptx,.wav,.mp3,.m4a,.ogg,.flac,.webm,image/png,image/jpeg,image/gif,image/webp,.mp4,.mov,.txt,.md,.csv,.tsv,.json,.log,.yaml,.yml,.xml,.html,.css,.js,.ts,.tsx,.py,.sh,.sql,.toml,.ini"
      onChange={(e) => {
        onAddFiles(Array.from(e.target.files ?? []));
        e.target.value = "";
      }}
    />
  );
  // A tool that is on (chosen skills, an open picker) shows on "+", so it is never out of sight.
  const moreActive = pickerOpen || appPickerOpen || chosenSkills.length > 0;

  return (
    <div
      className="chat-composer shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-6"
      onDragOver={(e) => {
        if (!onAddFiles || !carriesFiles(Array.from(e.dataTransfer.types))) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!onAddFiles || !carriesFiles(Array.from(e.dataTransfer.types))) return;
        e.preventDefault();
        setDragging(false);
        onAddFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="mx-auto max-w-3xl">
        {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
        {attachNotice && <p role="status" className="mb-2 text-sm text-warning">{attachNotice}</p>}
        {offerVoiceChat && voiceChatNotice?.key === draftKey && <p role="status" data-testid="voice-chat-problem" className="mb-2 text-sm text-warning">{t(voiceChatNotice.problem)}</p>}
          <AppPicker value={value} onChange={onChange} expanded={appPickerOpen} onClose={() => setAppPickerOpen(false)} />
        <div
          className={cn(
            "composer-box flex flex-col rounded-2xl border bg-raised p-2 shadow-sm transition-colors duration-(--dur-fast) focus-within:border-accent/60",
            dragging ? "border-accent bg-accent/10" : "border-line",
          )}
        >
          {!phone && recorder}
          {/(?:api[_-]?key|token|password)\s*[:=]|\b(?:sk-|ghp_|github_pat_|xoxb-|lin_api_|ntn_|sk_live_|sk_test_)/i.test(value) && <p role="alert" className="m-2 text-sm text-danger">This may contain a credential. Remove it and use the Apps page. Rotate any key you already shared; credentials must not be saved in notes.</p>}
          {onRemoveFile && files.length > 0 && (
            <div className="px-2 pt-1 pb-1">
              <PendingAttachments files={files} onRemove={onRemoveFile} disabled={sending} />
            </div>
          )}
          {chips.length > 0 && (
            <ul aria-label={t("composer.pastedList")} className="flex flex-wrap gap-1.5 px-2 pt-1 pb-1">
              {chips.map((text, i) => (
                <li key={`${i}-${text.length}`} className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-inset py-0.5 pl-2.5 pr-1 text-xs text-ink">
                  <span className="truncate" title={text.slice(0, 200)}>{t("composer.pasted", { count: text.length.toLocaleString() })}</span>
                  <button type="button" disabled={sending} onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(removePaste(value, text)); setPastes((all) => all.filter((p) => p !== text)); }} aria-label={t("composer.removePasted")} className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink touch:size-8">
                    <X size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {chosenSkills.length > 0 && onToggleSkill && (
            <ul aria-label={t("composer.skillsForMessage")} className="flex flex-wrap gap-1.5 px-2 pt-1 pb-1">
              {chosenSkills.map((name) => (
                <li key={name} className="inline-flex max-w-full items-center gap-1 rounded-full border border-accent/40 bg-accent/10 py-0.5 pl-2.5 pr-1 text-xs text-ink">
                  <Sparkles size={12} aria-hidden="true" className="shrink-0 text-accent" />
                  <span className="truncate font-mono">{name}</span>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onToggleSkill(name)} aria-label={t("composer.removeSkill", { name })} className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink">
                    <X size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {slashOpen && completions.length > 0 && (
            <ul id={menuId} role="listbox" aria-label={t("composer.skills")} className="mx-2 mb-2 max-h-48 overflow-y-auto rounded-field border border-line bg-raised text-sm shadow-md">
              {completions.map((s, i) => (
                <li key={s.name} role="presentation">
                  <button id={`${menuId}-${i}`} type="button" role="option" aria-selected={i === activeIndex}
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setMenu({ context: menuContext, index: i, dismissed: false })}
                    onClick={() => pick(s.name)}
                    className={cn("flex w-full min-w-0 cursor-pointer flex-col px-3 py-1.5 text-left hover:bg-hover", i === activeIndex && "bg-hover")}>
                    <span className="font-mono text-xs">/{s.name}</span>
                    <span className="truncate text-xs text-muted">{s.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {slashOpen && completions.length === 0 && (
            <p role="status" className="px-3 py-2 text-xs text-muted">
              {chosenSkills.length >= MAX_SKILLS_PER_MESSAGE
                ? t("composer.skillsLimitReached", { max: MAX_SKILLS_PER_MESSAGE })
                : enabledSkills.length === 0
                  ? t("composer.noEnabledSkills")
                  : t("composer.noMatchingSkills")}
            </p>
          )}
          {pickerOpen && onToggleSkill && (
            <div role="group" aria-label={t("composer.pickSkillsButton")} className="mx-2 mb-2 max-h-48 overflow-y-auto rounded-field border border-line bg-raised text-sm shadow-md">
              {enabledSkills.length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted">{t("composer.noEnabledSkills")}</p>
              ) : (
                enabledSkills.map((s) => {
                  const on = chosenSkills.includes(s.name);
                  const full = !on && chosenSkills.length >= MAX_SKILLS_PER_MESSAGE;
                  return (
                    <label key={s.name} className={cn("flex min-w-0 items-start gap-2 px-3 py-1.5", full ? "opacity-50" : "cursor-pointer hover:bg-hover")}>
                      <input type="checkbox" className="mt-1" checked={on} disabled={full} onChange={() => onToggleSkill(s.name)} />
                      <span className="min-w-0">
                        <span className="block font-mono text-xs">/{s.name}</span>
                        <span className="block truncate text-xs text-muted">{s.description}</span>
                      </span>
                    </label>
                  );
                })
              )}
              {enabledSkills.length > 0 && <p className="px-3 py-1 text-xs text-faint">{t("composer.skillsLimit", { max: MAX_SKILLS_PER_MESSAGE })}</p>}
            </div>
          )}
          {dragging && <p className="px-3 pb-1 text-xs text-accent">{t("composer.dropAttach")}</p>}

          <div className={phone ? "composer-row" : "contents"}>
          {phone && (
            <button ref={more} type="button" className="composer-more" aria-haspopup="dialog" aria-expanded={moreOpen}
              aria-label={moreActive ? t("composer.moreActive") : t("composer.more")} onClick={() => setMoreOpen(true)}>
              <Plus size={20} aria-hidden="true" />
              {moreActive && <span className="composer-more-dot" aria-hidden="true" />}
            </button>
          )}
          {phone && fileInput}
          {/* Full-width textarea */}
          <div className="relative w-full">
            <textarea
              ref={box}
              value={value}
              onChange={(e) => {
                setMenu({ context: "", index: 0, dismissed: false });
                onChange(e.target.value);
              }}
              onFocus={() => {
                setFocused(true);
                setMenu({ context: "", index: 0, dismissed: false });
              }}
              onBlur={() => { setFocused(false); dismissMenu(); }}
              aria-autocomplete={onToggleSkill ? "list" : undefined}
              aria-haspopup={onToggleSkill ? "listbox" : undefined}
              aria-controls={activeOption ? menuId : undefined}
              aria-activedescendant={activeOption}
              onPaste={(e) => {
                if (voicePhase !== "idle") { e.preventDefault(); return; }
                const pasted = Array.from(e.clipboardData.files);
                if (pasted.length === 0) {
                  const text = e.clipboardData.getData("text");
                  if (isLongPaste(text) && !sending) {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const at = el.selectionStart;
                    onChange(value.slice(0, at) + text + value.slice(el.selectionEnd));
                    setPastes((all) => [...all, text]);
                  }
                  return;
                }
                if (!onAddFiles) return;
                e.preventDefault();
                if (!running) onAddFiles(pasted);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                if (slashOpen && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && completions.length > 0) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const index = (activeIndex + (e.key === "ArrowDown" ? 1 : -1) + completions.length) % completions.length;
                    setMenu({ context: menuContext, index, dismissed: false });
                    document.getElementById(`${menuId}-${index}`)?.scrollIntoView({ block: "nearest" });
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    pick(completions[activeIndex].name);
                    return;
                  }
                }
                if (e.key === "Escape" && (slashOpen || pickerOpen || appPickerOpen)) {
                  e.preventDefault();
                  e.stopPropagation();
                  dismissMenu();
                  setPickerOpen(false);
                  setAppPickerOpen(false);
                  return;
                }
                if (isSendKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode })) {
                  e.preventDefault();
                  send();
                }
              }}
              readOnly={voicePhase === "recording" || voicePhase === "transcribing"}
              rows={1}
              placeholder={blockedReason ?? (workingMode === "steer" ? t("composer.steerPlaceholder") : workingMode === "queue" ? t("composer.queuePlaceholder") : placeholderHint ?? (phone ? t("composer.label") : t("composer.placeholder")))}
              aria-label={t("composer.label")}
              className="voice-composer-input block w-full max-h-52 min-h-11 resize-none bg-transparent px-2.5 pt-1.5 pb-1 text-[15px] leading-relaxed text-ink outline-none placeholder:text-faint focus-visible:outline-none"
            />
          </div>

          {/* Action Toolbar */}
          {phone && recorder}
          <div className={cn("flex items-center justify-between gap-2 px-1 pt-1", phone && "composer-actions")}>
            {!phone && <div className="flex min-w-0 flex-wrap items-center gap-1">
              {onJob && <Button className="min-h-11 min-w-11 px-2" disabled={sending || running} onClick={onJob}>{t("jobs.action")}</Button>}
          <button type="button" className="app-mention" aria-expanded={appPickerOpen} aria-label={t("composer.chooseApp")} onClick={() => setAppPickerOpen(open => !open)}>@app</button>
              {onAddFiles && (
                <div className="relative">
                  {fileInput}
                  <Menu trigger={<button type="button" disabled={sending} aria-label={t("composer.attachButton")} className="inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-hover"><Paperclip size={18} aria-hidden="true" /></button>}>
                    <MenuItem onSelect={() => picker.current?.click()}>Attach files</MenuItem>
                    {onAudioLink && <MenuItem onSelect={onAudioLink}>{t("chat.audioLink")}</MenuItem>}
                    {onSaveAsSkill && <MenuItem onSelect={onSaveAsSkill}>{t("composer.saveSkill")}</MenuItem>}
                  </Menu>
                </div>
              )}
              {onToggleSkill && (
                <Tooltip content={t("composer.pickSkills")}>
                  <button
                    type="button"
                    onClick={() => {
                      dismissMenu();
                          setPickerOpen((open) => !open);
                    }}
                    disabled={sending || running}
                    aria-label={t("composer.pickSkillsButton")}
                    aria-expanded={pickerOpen}
                    className={cn(
                      "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors duration-(--dur-fast) hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 touch:size-10",
                      (pickerOpen || chosenSkills.length > 0) && "text-accent bg-accent/10"
                    )}
                  >
                    <Sparkles size={18} aria-hidden="true" />
                  </button>
                </Tooltip>
              )}
            </div>}

            <div className="flex items-center gap-2">
              {running ? (
                <>
                  {workingMode && (
                    <Tooltip content={workingMode === "steer" ? t("composer.steerHint") : t("composer.queueHint")}>
                      <span>
                        <button
                          type="button"
                          onClick={send}
                          disabled={!canSend}
                          aria-label={workingMode === "steer" ? t("composer.steerHint") : t("composer.queueHint")}
                          className="composer-send inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent-fill text-accent-fg shadow-xs transition-all duration-(--dur-fast) hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 touch:size-10"
                        >
                          <ArrowUp size={16} aria-hidden="true" />
                        </button>
                      </span>
                    </Tooltip>
                  )}
                  <Tooltip content={stopping ? t("composer.stopping") : t("composer.stopGenerating")}>
                    <button
                      type="button"
                      onClick={onStop}
                      disabled={stopping}
                      aria-label={stopping ? t("composer.stoppingLabel") : t("composer.stopGenerating")}
                      className="composer-stop inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-danger/40 bg-danger/10 text-danger shadow-xs transition-colors duration-(--dur-fast) hover:bg-danger/20 disabled:cursor-not-allowed disabled:opacity-50 touch:size-10"
                    >
                      <Square size={13} aria-hidden="true" />
                    </button>
                  </Tooltip>
                </>
              ) : (
                <>
                {offerVoiceChat && !phone && (
                  <Tooltip content={t("voiceChat.start")}>
                    <button type="button" onClick={startVoiceChat} aria-label={t("voiceChat.start")} data-testid="voice-chat-start" className="voice-chat-start">
                      <AudioLines size={18} aria-hidden="true" />
                    </button>
                  </Tooltip>
                )}
                <Tooltip content={sending ? t("composer.sending") : canSend ? t("composer.sendHint") : (blockedReason ?? t("composer.enterMessageHint"))}>
                  <span>
                    <button
                      type="button"
                      onClick={send}
                      disabled={!canSend}
                      aria-label={t("composer.sendMessage")}
                      className="composer-send inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent-fill text-accent-fg shadow-xs transition-all duration-(--dur-fast) hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 touch:size-10"
                    >
                      <ArrowUp size={16} aria-hidden="true" />
                    </button>
                  </span>
                </Tooltip>
                </>
              )}
            </div>
          </div>
          </div>
        </div>
        {phone && (
          <Dialog open={moreOpen} onOpenChange={setMoreOpen} title={t("composer.more")} size="sm">
            <div className="composer-sheet">
              {onJob && <button type="button" className="composer-sheet-action" disabled={sending || running} onClick={() => fromMore(onJob)}><ListChecks size={20} aria-hidden="true" /><span>{t("jobs.action")}</span></button>}
              <button type="button" className="composer-sheet-action" data-action="app" aria-pressed={appPickerOpen} onClick={() => fromMore(() => setAppPickerOpen(open => !open))}><AtSign size={20} aria-hidden="true" /><span>{t("composer.chooseApp")}</span></button>
              {/* The file chooser opens inside the tap itself: some phones refuse it a moment later. */}
              {onAddFiles && <button type="button" className="composer-sheet-action" disabled={sending} onClick={() => { picker.current?.click(); setMoreOpen(false); }}><Paperclip size={20} aria-hidden="true" /><span>{t("composer.attachButton")}</span></button>}
              {onAddFiles && onAudioLink && <button type="button" className="composer-sheet-action" disabled={sending} onClick={() => fromMore(onAudioLink)}><Link2 size={20} aria-hidden="true" /><span>{t("chat.audioLink")}</span></button>}
              {onAddFiles && onSaveAsSkill && <button type="button" className="composer-sheet-action" disabled={sending} onClick={() => fromMore(onSaveAsSkill)}><Save size={20} aria-hidden="true" /><span>{t("composer.saveSkill")}</span></button>}
              {onToggleSkill && (
                <button type="button" className="composer-sheet-action" disabled={sending || running} aria-pressed={pickerOpen}
                  onClick={() => fromMore(() => { dismissMenu(); setPickerOpen(open => !open); })}>
                  <Sparkles size={20} aria-hidden="true" /><span>{t("composer.pickSkillsButton")}</span>
                  {chosenSkills.length > 0 && <span className="composer-sheet-count">{chosenSkills.length}</span>}
                </button>
              )}
              {offerVoiceChat && <button type="button" className="composer-sheet-action" data-testid="voice-chat-start" onClick={() => fromMore(startVoiceChat)}><AudioLines size={20} aria-hidden="true" /><span>{t("voiceChat.start")}</span></button>}
              <div ref={setLanguageHost} />
            </div>
          </Dialog>
        )}
        {blockedAction && blockedReason && (
          <div className="mt-2 px-3">
            <Button variant="primary" size="sm" onClick={blockedAction.onClick}>{blockedAction.label}</Button>
          </div>
        )}
        {blockedReason && value.trim() !== "" && <p className="mt-1.5 px-3 text-xs text-muted">{blockedReason}</p>}
      </div>
    </div>
  );
}
