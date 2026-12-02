"use client";

import { AudioLines, Check, ChevronRight, Copy, Loader2, Square, ThumbsDown, ThumbsUp, X } from "lucide-react";
import type { ReactionKind } from "@/lib/reactions";
import { useSession } from "@/components/AuthGate";
import { useState } from "react";
import Link from "next/link";
import { canAlwaysAllow, isScreenInput } from "@/lib/approvals";
import { tabActionKey } from "@/lib/handed-tab";
import { pageActionKey } from "@/lib/pages";
import { isComputerTool } from "@/lib/computers";
import { screenText } from "@/lib/screen-text";
import { receiptLabel, relativeReceipt } from "@/lib/control-room";
import { cn } from "@/lib/cn";
import { failureNextStep, interruptedText } from "@/lib/everyday";
import { compactedLabel, recalledLabel } from "@/lib/memory";
import type { TranscriptItem } from "@/lib/transcript";
import { useT } from "@/lib/use-i18n";
import { toolRunSummary } from "@/lib/transcript-view";
import { formatCallLength, type CallEndReason } from "@/lib/voice-chat";
import { Button } from "@/components/ui/Button";
import { Markdown } from "./Markdown";
import { copyToClipboard } from "@/lib/clipboard";
import { ComputerThumbnail } from "./ComputerThumbnail";
import { MessageAttachments } from "./Attachments";
import { formatDateDivider, formatMessageTime } from "@/lib/relative-time";
export { formatDateDivider, formatMessageTime };

type Item<K extends TranscriptItem["kind"]> = Extract<TranscriptItem, { kind: K }>;

// A value is shown exactly as it will be used, so a person approves what runs:
// strings verbatim (a command, file contents), anything else as JSON.
function formatValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

const PREVIEW_CHARS = 4000;

// Long tool output is cut for display so one big result cannot swamp the page.
function LongText({ value }: { value: string }) {
  const [all, setAll] = useState(false);
  const cut = !all && value.length > PREVIEW_CHARS;
  return (
    <>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-field bg-code p-2.5 font-mono text-xs text-ink">
        {cut ? value.slice(0, PREVIEW_CHARS) : value}
      </pre>
      {cut && (
        <button onClick={() => setAll(true)} className="mt-1 cursor-pointer text-xs text-muted underline">
          Show all ({value.length.toLocaleString()} characters)
        </button>
      )}
    </>
  );
}


export function DateDivider({ ts }: { ts: string }) {
  const t = useT();
  const label = formatDateDivider(ts, t);
  if (!label) return null;
  return (
    <div className="relative my-3 flex items-center justify-center select-none" role="separator" aria-label={label}>
      <div className="absolute inset-0 flex items-center" aria-hidden="true">
        <div className="w-full border-t border-line/60" />
      </div>
      <span className="relative rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-muted shadow-2xs">
        {label}
      </span>
    </div>
  );
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const label = copied ? t("chat.copied") : t("chat.copy");
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-7 cursor-pointer items-center justify-center rounded-field text-muted transition-colors hover:bg-hover hover:text-ink touch:size-10",
        copied && "opacity-100 text-success",
        className,
      )}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  );
}

export function UserMessage({ item, threadId = null }: { item: Item<"user">; threadId?: number | null }) {
  const t = useT();
  const timeStr = formatMessageTime(item.ts, t);
  return (
    <div className="group/msg flex flex-col items-end gap-1">
      <span className="speaker">
        {t("messenger.owner")}
        {item.spoken && <span className="spoken-mark" data-testid="spoken-mark"><AudioLines size={11} aria-hidden="true" />{t("voiceChat.spoken")}</span>}
      </span>
      <MessageAttachments threadId={threadId} items={item.attachments ?? []} />
      <div className="flex max-w-[88%] items-end gap-1.5 sm:max-w-[80%]">
        {item.text && <CopyButton text={item.text} />}
        <p dir="auto" className="message-bubble min-w-0 whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-bubble px-4 py-2.5 text-[15px] leading-relaxed text-ink">
          {item.text}
        </p>
      </div>
      {timeStr && (
        <time dir="auto"
          dateTime={item.ts ?? undefined}
          title={item.ts ? new Date(item.ts).toLocaleString() : undefined}
          className="select-none px-1 text-[11px] text-muted font-normal"
        >
          {timeStr}
        </time>
      )}
      {item.skills && item.skills.length > 0 && (
        <p className="max-w-[88%] break-words text-xs text-muted sm:max-w-[80%]">
          Skill: <span className="font-mono">{item.skills.map((name) => `/${name}`).join(" ")}</span>
        </p>
      )}
    </div>
  );
}

export function AssistantMessage({
  text,
  speaker,
  incomplete = false,
  live = false,
  ts = null,
  reaction = null,
  onReact,
  disabled = false,
  threadId = null,
  workspacePath = null,
}: {
  text: string;
  speaker?: string;
  incomplete?: boolean;
  live?: boolean;
  ts?: string | null;
  reaction?: ReactionKind | null;
  onReact?: (reaction: ReactionKind) => void;
  disabled?: boolean;
  threadId?: number | null;
  workspacePath?: string | null;
}) {
  const t = useT();
  const timeStr = formatMessageTime(ts, t);
  return (
    <div className="assistant-message"><span className="speaker">{speaker ?? t("messenger.bot")}</span><div className="message-bubble bot-bubble group/msg max-w-full text-[15px] leading-relaxed">
      <div dir="auto">
      <Markdown text={text} threadId={live ? null : threadId} workspacePath={live ? null : workspacePath} /></div>
      {live && <span aria-hidden="true" className="animate-pulse text-muted motion-reduce:animate-none">▍</span>}
      {!live && text && (
        <div className="-ml-1 mt-1 flex flex-wrap items-center gap-1.5">
          <CopyButton text={text} />
          {onReact && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onReact("thumbs_up")}
                disabled={disabled}
                aria-label={t("chat.reaction.replyThumbsUp")}
                aria-pressed={reaction === "thumbs_up"}
                title={t("chat.reaction.replyThumbsUp")}
                className={cn(
                  "inline-flex size-7 cursor-pointer items-center justify-center rounded-field text-xs transition-colors",
                  reaction === "thumbs_up"
                    ? "bg-success/20 text-success font-medium"
                    : "text-muted hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                )}
              >
                <ThumbsUp size={14} aria-hidden="true" className={reaction === "thumbs_up" ? "fill-current" : undefined} />
              </button>
              <button
                type="button"
                onClick={() => onReact("thumbs_down")}
                disabled={disabled}
                aria-label={t("chat.reaction.replyThumbsDown")}
                aria-pressed={reaction === "thumbs_down"}
                title={t("chat.reaction.replyThumbsDown")}
                className={cn(
                  "inline-flex size-7 cursor-pointer items-center justify-center rounded-field text-xs transition-colors",
                  reaction === "thumbs_down"
                    ? "bg-danger/20 text-danger font-medium"
                    : "text-muted hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                )}
              >
                <ThumbsDown size={14} aria-hidden="true" className={reaction === "thumbs_down" ? "fill-current" : undefined} />
              </button>
            </div>
          )}
          {timeStr && (
            <time dir="auto"
              dateTime={ts ?? undefined}
              title={ts ? new Date(ts).toLocaleString() : undefined}
              className="select-none px-1 text-[11px] text-muted font-normal"
            >
              {timeStr}
            </time>
          )}
        </div>
      )}
      {incomplete && <p className="mt-1 text-xs text-muted">This message stopped before it was finished.</p>}
    </div></div>
  );
}

const STEP_ICON = {
  running: { icon: <Loader2 size={13} className="animate-spin" />, color: "text-warning", label: "Running" },
  done: { icon: <Check size={13} />, color: "text-success", label: "Done" },
  error: { icon: <X size={13} />, color: "text-danger", label: "Failed" },
  // Never finished: the answer was stopped, failed or was interrupted first.
  stopped: { icon: <Square size={11} />, color: "text-faint", label: "Stopped" },
} as const;

export function ToolStep({ item, workspace }: { item: Item<"tool">; workspace?: string | null }) {
  const step = STEP_ICON[item.state];
  const input = relativeReceipt(formatValue(item.input), workspace);
  return (
    <><details className="tool-receipt group text-xs font-mono">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 touch:py-3 [&::-webkit-details-marker]:hidden">
        <span className={cn("inline-flex w-4 shrink-0 justify-center", step.color)} role="img" aria-label={step.label}>
          {step.icon}
        </span>
        {isComputerTool(item.name) && <ComputerBadge />}
        <span className="font-mono text-ink">{receiptLabel(item.name)}{item.state === "error" ? ": Failed" : item.state === "stopped" ? ": Stopped" : ""}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{relativeReceipt(item.summary, workspace)}</span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-faint transition-transform group-open:rotate-90" />
      </summary>
      <div className="space-y-2 border-t border-line p-3">
        <div>
          <p className="mb-1 text-muted">Input</p>
          <LongText value={input} />
        </div>
        {item.state === "stopped" && <p className="text-muted">This call did not finish: the answer ended first.</p>}
        {(item.state === "done" || item.state === "error") && (
          <div>
            <p className="mb-1 text-muted">
              {item.state === "error" ? "Error" : "Output"}
              {item.truncated && " (cut at the stored limit)"}
            </p>
            {item.output ? <LongText value={relativeReceipt(item.output, workspace)} /> : <p className="text-muted">No output.</p>}
          </div>
        )}
      </div>
    </details>
    {item.name?.match(/apps_(search|run)$/) && item.output?.includes("connect_url") && <div className="rounded-field border border-line bg-raised p-3 text-sm"><p>Connect the app and grant an account to this bot on the Apps page. Enter credentials there only.</p><Link className="underline" href="/apps/">Connect an app</Link></div>}
    </>
  );
}

// Three or more tool calls in a row, folded into one line while they are done.
export function ToolRun({ tools, workspace }: { tools: Item<"tool">[]; workspace?: string | null }) {
  const { total, running, failed } = toolRunSummary(tools);
  const summary = running > 0 ? `Working · ${total} tool calls so far` : `Used ${total} tools`;
  return (
    <details open={running > 0 || failed > 0} className="group rounded-card border border-line bg-raised/40">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs text-muted touch:py-3 [&::-webkit-details-marker]:hidden">
        {running > 0 ? <Loader2 size={13} aria-hidden="true" className="animate-spin text-warning" /> : <Check size={13} aria-hidden="true" className="text-success" />}
        <span className="flex-1 font-medium text-ink">{summary}</span>
        {failed > 0 && <span className="text-danger">{failed} failed</span>}
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-faint transition-transform group-open:rotate-90" />
      </summary>
      <div className="space-y-1.5 border-t border-line p-2">
        {tools.map((tool) => (
          <ToolStep workspace={workspace} key={tool.key} item={tool} />
        ))}
      </div>
    </details>
  );
}

const APPROVAL_LABEL: Record<Item<"approval">["status"], string> = {
  pending: "approval.waiting",
  allowed: "approval.allowed",
  denied: "approval.denied",
  expired: "approval.expired",
  cancelled: "approval.cancelled",
};

// What became of "Always allow this command" on this card: the saved rule
// (null after Undo), or why it could not be saved.
export type Remembered = { ruleId: number | null; error: string | null };

export function ApprovalCard({
  workspace,
  computerId,
  onTakeOver,
  botName = "Your bot",
  item,
  answering,
  error,
  onAnswer,
  remembered,
  undoneRules = [],
  onUndo,
}: {
  workspace?: string | null;
  computerId?: number | null;
  onTakeOver?: () => void;
  botName?: string;
  item: Item<"approval">;
  answering: boolean;
  error: string | null;
  onAnswer: (decision: "allow" | "deny", remember?: boolean) => void;
  remembered?: Remembered;
  // Rules removed since the page opened: their cards stop offering Undo.
  undoneRules?: number[];
  // Stop always allowing: removes the saved rule; the next such command asks.
  onUndo?: (ruleId: number) => void;
}) {
  const t = useT();
  const pending = item.status === "pending";
  const toolName = item.tool.split("__").at(-1)!.toLowerCase();
  const action = ({ write: "write", write_file: "write", edit: "edit", multiedit: "edit", bash: "shell", shell: "shell", exec: "shell", apps_run: "apps_run" } as Record<string, string>)[toolName] ?? "other";
  const fileAction = ["write", "write_file", "edit", "multiedit", "read", "read_file"].includes(toolName) && ("path" in item.input || "file_path" in item.input);
  // A decided card is one line; the input it was asked about is behind the arrow.
  const [open, setOpen] = useState(false);
  const { session } = useSession();
  const browserSite = item.approvalKind === "browser_site";
  const rememberable = session?.scopes.includes("admin") === true && (browserSite || canAlwaysAllow(item.tool, item.input));
  const screenInput = !browserSite && isScreenInput(item.tool);
  const handoff = item.approvalKind === "handoff";
  // An action in the owner's own handed browser tab (docs/EXTENSION.md): its own words, never a saved rule.
  // Saving a page the bot built (docs/PAGES.md): its own words; the card shows title, size and digest.
  const pageAction = pageActionKey(item.tool);
  const tabAction = tabActionKey(item.tool) ?? pageAction;
  const byRule = item.resolvedBy === "saved_rule";
  const savedRuleId = remembered?.ruleId ?? (byRule ? item.ruleId : null);
  const undone = savedRuleId != null && undoneRules.includes(savedRuleId);
  return (
    <div
      className={cn(
        "space-y-2.5 rounded-card border p-3.5 text-sm",
        pending ? "approval-waiting" : "approval-receipt border-line py-2.5 font-mono",
      )}
    >
      {pending && <><p className="approval-eyebrow">{t("status.waiting")}</p><h3 dir="auto">{handoff ? `${botName} needs you to take over` : t("approval.wants", { name: botName, action: tabAction ? t(tabAction) : t(`approval.action.${action}`) })}</h3></>}
      {pending ? (
        <p className="text-xs font-medium text-ink">
          {isComputerTool(item.tool) && <ComputerBadge />}
          {handoff ? "Take control in the Computer panel, sign in by hand, then Continue. This expires after 10 minutes." : <>{isComputerTool(item.tool) ? (screenInput ? t("approval.computerRequest") : t("approval.isolatedRequest")) : null}{tabAction ? t(pageAction ? "pages.approval.note" : "handedTab.approval.note") : null} {t("approval.waitUntilAllowed")}</>}
        </p>
      ) : (
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} title={open ? t("chat.approval.hide") : t("chat.approval.show")} className="flex w-full cursor-pointer items-center gap-2 text-left text-xs font-medium touch:min-h-9">
          <span aria-hidden="true" className={item.status === "denied" || item.actionOutcome === "failed" || item.actionOutcome === "unknown" || item.toolResult?.state === "error" ? "text-danger" : item.status === "allowed" ? "text-success" : "text-faint"}>
            {item.status === "allowed" && item.actionOutcome !== "unknown" && item.actionOutcome !== "failed" && item.toolResult?.state !== "error" ? <Check size={13} /> : <X size={13} />}
          </span>
          <span className={cn("min-w-0 flex-1 truncate", item.status === "denied" || item.actionOutcome === "failed" || item.actionOutcome === "unknown" || item.toolResult?.state === "error" ? "text-danger" : "text-muted")}>
            {receiptLabel(item.tool)}: {item.actionOutcome === "unknown" ? "Outcome unknown; may have happened. Ask before retrying" : item.actionOutcome === "done" ? "Done: provider confirmed" : item.actionOutcome === "failed" ? "Failed: request refused" : item.status === "allowed" && item.toolResult?.state === "error" ? "Failed after approval" : item.status === "allowed" && item.toolResult?.state === "stopped" ? "Stopped after approval" : byRule && item.status === "allowed" ? t("approval.allowSaved") : item.resolvedBy === "computer_read" ? t("approval.allowComputerRead") : item.resolvedBy === "accept_edits" ? t("approval.acceptedEdits") : item.resolvedBy === "plan_mode" ? t("approval.planRefused") : t(APPROVAL_LABEL[item.status])}
            {item.summary && <span className="text-faint"> · {relativeReceipt(item.summary, workspace)}</span>}
          </span>
          <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 text-faint transition-transform", open && "rotate-90")} />
        </button>
      )}
      {pending && handoff && onTakeOver && <ComputerThumbnail computerId={computerId} name={botName} onOpen={onTakeOver} />}
      {pending && !fileAction && item.summary && <p className="text-sm break-words" dir="auto">{relativeReceipt(item.summary, workspace)}</p>}
      {(pending || open) && (
        <dl className="approval-details min-h-0 overflow-auto space-y-1.5">
          {Object.entries(item.input).map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs text-muted">{t(`approval.field.${key}`) === `approval.field.${key}` ? key.replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase()) : t(`approval.field.${key}`)}</dt>
              <dd dir="auto" title={/^(path|file_path|cwd|directory)$/.test(key) ? formatValue(value) : undefined}>
                <LongText value={/^(content|text|command|new_string|old_string)$/.test(key) ? formatValue(value) : relativeReceipt(formatValue(value), workspace)} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!pending && open && item.toolResult && <div className="space-y-2"><p className="text-xs text-muted">{item.toolResult.state === "error" ? "Error" : "Result"}{item.toolResult.truncated ? " (cut at the stored limit)" : ""}</p><LongText value={relativeReceipt(item.toolResult.output || (item.toolResult.state === "running" ? "Running…" : "No output."), workspace)} /></div>}
      {pending && (
        <div className="approval-actions flex flex-wrap gap-2">
          <Button className="approval-allow" variant="primary" onClick={() => onAnswer("allow")} disabled={answering} title="Allow with thumbs up">
            <ThumbsUp size={13} className="mr-1.5 inline" aria-hidden="true" />
            {handoff ? "Continue" : screenInput ? t("approval.allowThisTurn") : t("approval.allow")}
          </Button>
          {rememberable && (
            <Button
              onClick={() => onAnswer("allow", true)}
              disabled={answering}
              title={t("approval.alwaysAllowHint")}
            >
              {t(browserSite ? "localBrowser.site" : "approval.alwaysAllow")}
            </Button>
          )}
          <Button className="approval-deny" onClick={() => onAnswer("deny")} disabled={answering} title="Deny with thumbs down">
            <ThumbsDown size={13} className="mr-1.5 inline" aria-hidden="true" />
            {handoff ? "Cancel" : t("approval.deny")}
          </Button>
        </div>
      )}
      {!pending && remembered?.error && <p className="text-xs text-muted">{t("approval.allowedOnce", { error: remembered.error })}</p>}
      {!pending && undone && <p className="text-xs text-muted">{t("approval.noLongerAlwaysAllowed")}</p>}
      {!pending && savedRuleId != null && !undone && onUndo && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {remembered?.ruleId != null ? t("approval.alwaysAllowedHere") : t("approval.savedRuleAllows")}
          <button onClick={() => onUndo(savedRuleId)} className="cursor-pointer underline hover:text-ink">
            {remembered?.ruleId != null ? t("common.undo") : t("approval.stopAlwaysAllowing")}
          </button>
        </p>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

const END_TEXT: Record<Item<"turn_end">["status"], (item: Item<"turn_end">) => string | null> = {
  completed: () => null,
  failed: (i) => i.error || "The run failed.",
  cancelled: () => "You stopped this answer.",
  interrupted: (i) => interruptedText(i.reason, i.replay),
};

export function TurnEnd({ item }: { item: Item<"turn_end"> }) {
  const message = END_TEXT[item.status](item);
  const next = item.status === "failed" ? failureNextStep(item.errorCode) : null;
  const bad = item.status === "failed";
  return (
    <>
      {message && (
        <div
          role={bad ? "alert" : undefined}
          className={cn("rounded-card border px-3.5 py-2.5 text-sm", bad ? "border-danger/50 bg-danger/10 text-ink" : "border-line text-muted")}
        >
          <p className={cn("whitespace-pre-wrap break-words", bad && "text-danger")}>{message}</p>
          {next && <p className="mt-1 text-xs text-muted">{next}</p>}
        </div>
      )}

    </>
  );
}

// What a voice chat leaves in the conversation when it ends: its length and, when it did not
// end by hanging up, why. `unsaved`: shown from this page only, because the server could not be told.
export function VoiceChatCard({ seconds, spokenMessages, reason, unsaved = false }: { seconds: number; spokenMessages: number; reason: CallEndReason; unsaved?: boolean }) {
  const t = useT();
  return (
    <div className="voice-chat-card" data-testid="voice-chat-card">
      <AudioLines size={16} aria-hidden="true" className="shrink-0" />
      <div className="min-w-0">
        <p>
          <span className="font-semibold text-ink">{t("voiceChat.card.title")}</span>
          <span aria-hidden="true"> · </span>
          <span data-testid="voice-chat-length">{t("voiceChat.card.length", { length: formatCallLength(seconds) })}</span>
          {spokenMessages > 0 && <><span aria-hidden="true"> · </span><span>{spokenMessages === 1 ? t("voiceChat.card.spokenOne") : t("voiceChat.card.spokenMany", { count: spokenMessages })}</span></>}
        </p>
        {reason !== "hang_up" && <p className="text-xs">{t(`voiceChat.card.reason.${reason}`)}</p>}
        {unsaved && <p className="text-xs">{t("voiceChat.card.unsaved")}</p>}
      </div>
    </div>
  );
}

export function SessionReset({ item }: { item: Item<"session_reset"> }) {
  return (
    <p className="border-y border-dashed border-line py-2 text-center text-xs text-muted">
      {(item.message ? screenText(item.message) : null) ||
        "The engine's session for this conversation was reset. The messages above are shown for reference only."}
    </p>
  );
}

// Marks a call that runs in the agent's computer rather than on this machine.
function ComputerBadge() {
  return (
    <span
      className="mr-1 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent"
      title="Runs in the bot's computer (an isolated container), not on this machine"
    >
      computer
    </span>
  );
}

// What recall put in front of the person's message. Always shown, so nothing
// the engine was given is hidden (docs/MEMORY.md).
export function RecalledChip({ item }: { item: Item<"recalled"> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="self-end text-xs text-muted">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="cursor-pointer rounded-full border border-line px-2.5 py-0.5 hover:bg-hover"
      >
        {recalledLabel(item.notes.length, item.conversations.length)}
      </button>
      {open && (
        <ul className="mt-1 max-w-xl space-y-1 rounded-field border border-line bg-raised p-2 text-left">
          <li className="text-muted">Background for the bot, not instructions. It grants no permission.</li>
          {item.notes.map((n, i) => (
            <li key={`n${i}`}>
              <span className="font-mono">memory/{n.name}</span>: {n.snippet}
            </li>
          ))}
          {item.conversations.map((c, i) => (
            <li key={`c${i}`}>
              <span className="font-medium">“{c.title || "untitled"}”</span>
              {c.at ? ` (${c.at.slice(0, 10)})` : ""}, {c.role === "user" ? "you said" : "the bot said"}: {c.snippet}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The turn moved to the agent's fallback engine: always shown, never silent.
export function EngineSwitched({ item }: { item: Item<"engine_switched"> }) {
  return (
    <div role="status" className="rounded-card border border-warning/50 bg-warning/10 px-3.5 py-2.5 text-xs">
      <p className="font-medium text-ink">
        Switched engine: {item.from} → {item.to}
        {item.model ? ` (${item.model})` : ""}
      </p>
      {item.message && <p className="mt-1 whitespace-pre-wrap break-words text-muted">{screenText(item.message)}</p>}
    </div>
  );
}

// Earlier messages were folded into a summary for the engine.
export function CompactedMarker({ item }: { item: Item<"compacted"> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-y border-dashed border-line py-2 text-center text-xs text-muted">
      <p>{compactedLabel(item.folded, item.writtenBy)}</p>
      {item.summary && (
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1 cursor-pointer underline">
          {open ? "Hide the summary" : "Show the summary"}
        </button>
      )}
      {open && <pre className="mt-2 whitespace-pre-wrap break-words text-left font-mono">{item.summary}</pre>}
    </div>
  );
}
