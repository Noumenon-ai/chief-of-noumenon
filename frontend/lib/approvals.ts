// Words for approvals, saved rules and the decision log. Pure: no React, no network.
import type { ApprovalRule, DecisionEntry, DecisionEvent, SentinelIssue } from "./api";

export const DECISION_EVENTS: { value: DecisionEvent; label: string }[] = [
  { value: "shown", label: "Asked" },
  { value: "allowed", label: "Allowed" },
  { value: "denied", label: "Denied" },
  { value: "auto_allowed", label: "Allowed by a saved rule" },
  { value: "expired", label: "Expired" },
  { value: "cancelled", label: "Cancelled" },
  { value: "app_call", label: "App call" },
  { value: "app_result", label: "App result" },
  { value: "undone", label: "Always-allow removed" },
];

export function decisionEventLabel(event: string): string {
  return DECISION_EVENTS.find((e) => e.value === event)?.label ?? event;
}

// One line saying what happened and who decided.
export function decisionText(entry: DecisionEntry): string {
  const what = entry.summary || entry.tool || "a tool call";
  switch (entry.event) {
    case "app_call":
      return `Connected app call: ${what}`;
    case "app_result":
      return `Connected app result: ${what}`;
    case "shown":
      return entry.rule?.startsWith("safety_floor:")
        ? `Asked about ${what} (a saved rule matched, but the safety floor holds it for you)`
        : `Asked about ${what}`;
    case "allowed":
      return entry.remembered ? `You allowed ${what} and chose to always allow it` : `You allowed ${what}`;
    case "denied":
      return entry.source === "plan_mode" ? `${what} was refused: plan only changes nothing` : `You denied ${what}`;
    case "auto_allowed":
      if (entry.source === "connector_read") return `${what} ran without asking: read-only connected app`;
      if (entry.source === "screen_turn_grant") return `${what} ran with your screen permission for this turn`;
      if (entry.source === "computer_screen_read") return `${what} ran without asking: reading the computer screen`;
      if (entry.source === "computer_browser_read") return `${what} ran without asking: reading the bot's browser`;
      if (entry.source === "handed_tab_read") return `${what} ran without asking: reading the browser tab you handed over`;
      if (entry.source === "computer_read") return `${what} ran without asking: reading inside the bot's computer`;
      if (entry.source === "accept_edits") return `${what} ran without asking: edits are accepted for this bot`;
      return `${what} ran without asking: a saved rule allowed it`;
    case "expired":
      return `Nobody answered about ${what} in time, so it did not run`;
    case "cancelled":
      return `The question about ${what} was withdrawn`;
    case "undone":
      return `You stopped always allowing ${ruleCommand(entry.rule) || "a command"}`;
    default:
      return what;
  }
}

// "exact@/work: git status" -> "git status".
export function ruleCommand(rule: string | null | undefined): string {
  if (!rule) return "";
  const at = rule.indexOf(": ");
  return at === -1 ? rule : rule.slice(at + 2);
}

export function ruleMatchLabel(rule: Pick<ApprovalRule, "match">): string {
  return rule.match === "prefix" ? "Starts with" : "Exactly";
}

export function ruleScopeLabel(rule: Pick<ApprovalRule, "workspace">): string {
  return rule.workspace ? `In ${rule.workspace.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || "/"}` : "In every folder";
}

// The card offers "Always allow this command" only where the backend can save
// one: a shell command with text.
export function canAlwaysAllow(tool: string, input: Record<string, unknown>): boolean {
  const command = input.command;
  // A computer's exec tool is a shell command too; its rules match the same way.
  return (tool === "Bash" || tool === "mcp__computer__exec" || tool === "api__shell") && typeof command === "string" && command.trim() !== "";
}

export function csvFileName(threadId: number | null | undefined, now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return threadId != null ? `decisions-thread-${threadId}-${day}.csv` : `decisions-${day}.csv`;
}

const ISSUE_KIND: Record<SentinelIssue["kind"], string> = {
  retry_loop: "Retry loop",
  repeated_denial: "Asked again after a denial",
  tool_error: "Tool error",
  turn_failure: "Failed answer",
};

export function issueKindLabel(kind: string): string {
  return ISSUE_KIND[kind as SentinelIssue["kind"]] ?? kind;
}

export function isScreenInput(tool: string): boolean {
  return /^mcp__computer__(click|double_click|move|drag|type|key|scroll|browser_(open|click|fill|type|press|tabs|dialog|restart|close))$/.test(tool);
}
