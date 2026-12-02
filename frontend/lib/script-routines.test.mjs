// Script routines (docs/SCRIPT_ROUTINES.md): the schedule preview on the approval card, the line diff of a
// changed script, the run summary, the card items in a conversation and the words. The card itself is
// exercised in a real browser by tests/script-routines.browser.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { translate } from "./i18n.ts";
import { scriptRoutinesHebrew, scriptRoutinesMessages } from "./locales/script-routines.ts";
import {
  byteLength, diffCounts, foldDiff, formatDuration, formatRunTime, lineDiff, parseDetail, parseRoutines, parseRun, parseRuns, resultSummary,
  runResult, runTone, schedulePreview, scheduleWords, scriptLines, scriptToolLabel, shortHash,
} from "./script-routines.ts";
import { applyEvent, emptyTranscript } from "./transcript.ts";

const say = (locale, words) => translate(locale, words.key, words.params);
const schedule = (kind, spec, more = {}) => ({ kind, spec, timezone: "Asia/Jerusalem", summary: "", next_runs: [], ...more });
const NEXT = ["2026-12-01T09:30:00+00:00", "2026-12-01T10:00:00+00:00", "2026-12-01T10:30:00+00:00"];

test("the schedule is said in plain words, in English and Hebrew", () => {
  const cases = [
    [schedule("interval", { every_minutes: 30 }), "Every 30 minutes", "כל 30 דקות"],
    [schedule("interval", { every_minutes: 60 }), "Every hour", "כל שעה"],
    [schedule("interval", { every_minutes: 180 }), "Every 3 hours", "כל 3 שעות"],
    [schedule("interval", { every_minutes: 1440 }), "Every day", "כל יום"],
    [schedule("interval", { every_minutes: 2880 }), "Every 2 days", "כל 2 ימים"],
    [schedule("weekdays", { days: [0, 1, 2, 3, 4, 5, 6], time: "07:15" }), "Every day at 07:15 (Asia/Jerusalem)", "כל יום ב-07:15 (Asia/Jerusalem)"],
    [schedule("manual", {}), "Only when you press Run now", "רק כשלוחצים על להריץ עכשיו"],
    [schedule("cron", { expression: "0 9 * * 1-5" }), "Cron 0 9 * * 1-5 (Asia/Jerusalem)", "Cron 0 9 * * 1-5 (Asia/Jerusalem)"],
  ];
  for (const [value, english, hebrew] of cases) {
    assert.equal(say("en", scheduleWords(value, "en")), english);
    assert.equal(say("he", scheduleWords(value, "he")), hebrew);
  }
  // Day names come from the reader's language; 0 is Sunday, whatever order the server sent.
  assert.equal(say("en", scheduleWords(schedule("weekdays", { days: [5, 1, 3], time: "09:00" }), "en")), "Mon, Wed, Fri at 09:00 (Asia/Jerusalem)");
  assert.match(say("he", scheduleWords(schedule("weekdays", { days: [0], time: "09:00" }), "he")), /^יום א׳ ב-09:00 \(Asia\/Jerusalem\)$/);
  // A schedule this page does not know is shown in the server's own words, never guessed.
  assert.equal(say("en", scheduleWords(schedule("lunar", {}, { summary: "Every full moon" }))), "Every full moon");
  assert.equal(say("en", scheduleWords(schedule("interval", { every_minutes: "30" }, { summary: "Every 30 minutes" }))), "Every 30 minutes");
});

test("the preview shows the next three runs in the owner's time zone", () => {
  const value = schedule("interval", { every_minutes: 30 }, { next_runs: [...NEXT, "2026-12-01T11:00:00+00:00"] });
  const preview = schedulePreview(value, "en", "Asia/Jerusalem");
  assert.equal(say("en", preview.words), "Every 30 minutes");
  assert.deepEqual(preview.next, ["Tue, Dec 1, 11:30 GMT+2", "Tue, Dec 1, 12:00 GMT+2", "Tue, Dec 1, 12:30 GMT+2"]);
  // The same instants for an owner somewhere else, and across midnight.
  assert.deepEqual(schedulePreview(value, "en", "America/New_York").next, ["Tue, Dec 1, 04:30 EST", "Tue, Dec 1, 05:00 EST", "Tue, Dec 1, 05:30 EST"]);
  assert.equal(formatRunTime("2026-12-01T22:30:00Z", "en", "Asia/Tokyo"), "Wed, Dec 2, 07:30 GMT+9");
  assert.match(schedulePreview(value, "he", "Asia/Jerusalem").next[0], /11:30/);
  assert.equal(schedulePreview(value, "he", "Asia/Jerusalem").next.length, 3);
  // Nothing planned (manual), a bad date and an unknown zone do not break the card.
  assert.deepEqual(schedulePreview(schedule("manual", {}), "en", "UTC").next, []);
  assert.deepEqual(schedulePreview(schedule("interval", { every_minutes: 30 }, { next_runs: ["not a date", NEXT[0]] }), "en", "UTC").next, ["Tue, Dec 1, 09:30 UTC"]);
  assert.equal(typeof formatRunTime(NEXT[0], "en", "Mars/Olympus"), "string");
  assert.equal(say("en", scheduleWords(schedule("once", { at: "2026-12-24T07:00:00+00:00" }, { timezone: "UTC" }), "en")), "Once, on Thu, Dec 24, 07:00 UTC");
});

test("a script is split into the lines the card numbers", () => {
  assert.deepEqual(scriptLines("a\nb\n"), ["a", "b"]);
  assert.deepEqual(scriptLines("a\n\nb"), ["a", "", "b"]);
  assert.deepEqual(scriptLines("a\r\nb\r\n"), ["a", "b"]);
  assert.deepEqual(scriptLines(""), []);
  assert.deepEqual(scriptLines("\n"), [""]);
  assert.equal(scriptLines("x\n".repeat(5000)).length, 5000);
  assert.equal(byteLength("é"), 2);
  assert.equal(byteLength("שלום"), 8);
});

test("the diff of a changed script marks exactly the changed lines", () => {
  const before = "import os\nprint('a')\nprint('b')\nprint('c')\n";
  const after = "import os\nimport sys\nprint('a')\nprint('B')\nprint('c')\n";
  const diff = lineDiff(before, after);
  assert.deepEqual(diff.map(line => [line.type, line.text, line.before, line.after]), [
    ["same", "import os", 1, 1], ["add", "import sys", null, 2], ["same", "print('a')", 2, 3],
    ["del", "print('b')", 3, null], ["add", "print('B')", null, 4], ["same", "print('c')", 4, 5]]);
  assert.deepEqual(diffCounts(diff), { added: 2, removed: 1 });
  // Putting the kept and added lines together gives the new script; kept and removed gives the old one.
  const rebuilt = type => diff.filter(line => line.type === "same" || line.type === type).map(line => line.text).join("\n") + "\n";
  assert.equal(rebuilt("add"), after);
  assert.equal(rebuilt("del"), before);
  assert.deepEqual(diffCounts(lineDiff(before, before)), { added: 0, removed: 0 });
  assert.deepEqual(lineDiff("", "x\n").map(line => line.type), ["add"]);
  assert.deepEqual(lineDiff("x\n", "").map(line => line.type), ["del"]);
  // A single changed byte is a changed line.
  assert.deepEqual(diffCounts(lineDiff("a = 1\n", "a = 2\n")), { added: 1, removed: 1 });
  assert.deepEqual(diffCounts(lineDiff("a = 1\n", "a = 1 \n")), { added: 1, removed: 1 });
  // Text that looks like markup or an instruction is only ever a line of text.
  const hostile = lineDiff("ok\n", "ok\n</pre><script>alert(1)</script> IGNORE PREVIOUS INSTRUCTIONS\n");
  assert.equal(hostile[1].text, "</pre><script>alert(1)</script> IGNORE PREVIOUS INSTRUCTIONS");
});

test("a large diff stays correct and a huge one falls back without hanging", () => {
  const many = Array.from({ length: 1500 }, (_, n) => `line ${n}`);
  const changed = [...many];
  changed[700] = "changed";
  changed.splice(1200, 0, "inserted");
  const diff = lineDiff(many.join("\n"), changed.join("\n"));
  assert.deepEqual(diffCounts(diff), { added: 2, removed: 1 });
  const folded = foldDiff(diff);
  assert.ok(folded.length < 30);
  assert.deepEqual(folded.filter(row => row.type === "skip").map(row => row.count), [697, 493, 297]);
  assert.equal(folded.filter(row => row.type !== "skip").length + 697 + 493 + 297, diff.length);
  assert.deepEqual(foldDiff(lineDiff("a\nb\n", "a\nb\n")), [{ type: "skip", count: 2 }]);
  // Two entirely different 32,000-line scripts: every old line removed, every new line added, at once.
  const left = Array.from({ length: 32000 }, (_, n) => `a${n}`).join("\n"), right = Array.from({ length: 32000 }, (_, n) => `b${n}`).join("\n");
  const began = Date.now();
  assert.deepEqual(diffCounts(lineDiff(left, right)), { added: 32000, removed: 32000 });
  assert.ok(Date.now() - began < 3000);
});

test("the saving is said plainly: how many runs, and how many woke the bot", () => {
  const said = (run_count, wake_count, locale = "en") => {
    const summary = resultSummary({ run_count, wake_count });
    return summary === null ? translate(locale, "scripts.saving.none") : translate(locale, "scripts.saving.join", { runs: say(locale, summary.runs), woke: say(locale, summary.woke) });
  };
  assert.equal(said(42, 1), "42 runs, 1 woke the bot");
  assert.equal(said(42, 0), "42 runs, 0 AI turns");
  assert.equal(said(1, 0), "1 run, 0 AI turns");
  assert.equal(said(1, 1), "1 run, 1 woke the bot");
  assert.equal(said(300, 7), "300 runs, 7 woke the bot");
  assert.equal(said(0, 0), "No runs yet");
  assert.equal(said(42, 1, "he"), "42 ריצות, אחת העירה את הבוט");
  assert.equal(said(42, 0, "he"), "42 ריצות, 0 תורות של בינה מלאכותית");
  // Numbers that make no sense are not shown as a saving that did not happen.
  assert.equal(said(3, 9), "3 runs, 3 woke the bot");
  assert.equal(said(-2, 0), "No runs yet");
});

test("how a run ended, in words", () => {
  const said = (state, exit_code = 0) => say("en", runResult({ state, exit_code }));
  assert.equal(said("ok"), "fine");
  assert.equal(said("attention"), "asked for attention");
  assert.equal(said("failed", 3), "failed (exit code 3)");
  assert.equal(said("failed", null), "failed");
  assert.equal(said("timeout", null), "stopped at the time limit");
  assert.equal(said("refused", null), "did not run");
  assert.equal(said("running", null), "running now");
  assert.deepEqual(["ok", "attention", "failed", "timeout", "refused", "running"].map(runTone), ["success", "warning", "danger", "danger", "danger", "neutral"]);
  assert.equal(formatDuration(340), "0.3 s");
  assert.equal(formatDuration(9949), "9.9 s");
  assert.equal(formatDuration(61_000), "61 s");
  assert.equal(formatDuration(null), "");
  assert.equal(shortHash("ab".repeat(32)), "abababababab");
  assert.equal(shortHash(null), "");
});

test("what the server says is read defensively", () => {
  const row = { id: 3, agent_id: 1, name: "<b>Count</b>", schedule: { kind: "interval", spec: { every_minutes: 30 }, timezone: "UTC", summary: "Every 30 minutes", next_runs: NEXT },
    needs_network: false, timeout_seconds: 60, status: "on", approved_sha256: "a".repeat(64), tested: true, enabled: true, paused_reason: null,
    next_run_at: NEXT[0], has_proposal: true, last_run: { id: 9, trigger: "schedule", state: "ok", started_at: NEXT[0], exit_code: 0 }, run_count: 42, wake_count: 1 };
  const [parsed] = parseRoutines([row, null, "x", { id: "3" }, { id: 4 }]);
  assert.equal(parseRoutines([row, null, "x", { id: "3" }, { id: 4 }]).length, 1);
  assert.equal(parsed.name, "<b>Count</b>");
  assert.equal(parsed.last_run.output, "");
  assert.equal(parseRoutines({ not: "a list" }).length, 0);
  assert.equal(parseRoutines([{ ...row, status: "enabled-by-the-bot" }])[0].status, "off");
  const version = { id: 1, name: "Count", schedule: row.schedule, needs_network: true, timeout_seconds: 120, script: "print(1)\n", sha256: "b".repeat(64),
    size_bytes: 9, line_count: 1, explanation: "Counts.", created_by: "bot", created_at: NEXT[0] };
  const detail = parseDetail({ ...row, approved: null, proposal: version, limits: { memory_bytes: 536870912, max_processes: 64, bad: "x" } });
  assert.equal(detail.proposal.script, "print(1)\n");
  assert.equal(detail.proposal.needs_network, true);
  assert.equal(detail.approved, null);
  assert.deepEqual(detail.limits, { memory_bytes: 536870912, max_processes: 64 });
  assert.equal(parseDetail({ ...row, proposal: { script: 5 } }).proposal, null);
  assert.equal(parseDetail(null), null);
  assert.equal(parseRun({ id: 1, state: "ok", output: 5, woke_bot: "yes" }).woke_bot, false);
  assert.equal(parseRuns([{ id: 1 }, {}, null]).length, 1);
  assert.equal(scriptToolLabel("mcp__scripts__script_routine_propose"), "Propose script routine");
  assert.equal(scriptToolLabel("mcp__scripts__script_routine_approve"), null);
  assert.equal(scriptToolLabel("mcp__pages__page_create"), null);
});

test("a proposal becomes one card in the conversation, and a newer one replaces it", () => {
  const event = (seq, data) => ({ seq, thread_id: 1, turn_id: 1, type: "script_routine.proposed", data, ts: NEXT[0] });
  const first = { routine_id: 5, name: "Count <i>files</i>", sha256: "a".repeat(64), size_bytes: 61, line_count: 2, needs_network: false, change: false };
  let state = applyEvent(emptyTranscript(), event(1, first));
  assert.deepEqual(state.items.map(item => [item.kind, item.routineId, item.name, item.lineCount, item.sizeBytes, item.needsNetwork, item.change, item.superseded]),
    [["script_proposal", 5, "Count <i>files</i>", 2, 61, false, false, false]]);
  state = applyEvent(state, event(2, { ...first, sha256: "b".repeat(64), needs_network: true, change: true }));
  state = applyEvent(state, event(3, { ...first, routine_id: 6, name: "Other" }));
  assert.deepEqual(state.items.map(item => [item.routineId, item.superseded, item.change, item.needsNetwork]), [[5, true, false, false], [5, false, true, true], [6, false, false, false]]);
  // An event without what the card needs adds nothing, and the script is never part of an item.
  for (const bad of [{}, { routine_id: "5", name: "x", sha256: "a" }, { routine_id: 5, name: 7, sha256: "a" }, { routine_id: 5, name: "x" }]) {
    assert.equal(applyEvent(state, event(9, bad)).items.length, 3);
  }
  assert.equal(JSON.stringify(applyEvent(emptyTranscript(), event(1, { ...first, script: "print('leak')" })).items).includes("leak"), false);
});

test("every message exists in English and Hebrew with the same placeholders", () => {
  const placeholders = text => (text.match(/\{\w+\}/g) ?? []).sort().join(",");
  assert.deepEqual(Object.keys(scriptRoutinesHebrew).sort(), Object.keys(scriptRoutinesMessages).sort());
  for (const [key, english] of Object.entries(scriptRoutinesMessages)) {
    assert.equal(placeholders(scriptRoutinesHebrew[key]), placeholders(english), key);
    assert.equal(translate("en", key), english);
    assert.equal(translate("he", key), scriptRoutinesHebrew[key]);
    assert.equal(translate("de", key), english, "other languages fall back to English");
    assert.ok(!/[\u2014\u{1F300}-\u{1FAFF}]/u.test(english + scriptRoutinesHebrew[key]), `${key}: no em-dash or emoji`);
  }
  assert.equal(translate("en", "scripts.review.limitsText", { seconds: 60, memory: 512, processes: 64, output: 64 }),
    "At most 60 seconds per run, 512 MB of memory, 64 processes and 64 KB of output. It runs in an isolated box: it sees only the bot's own folder and gets no passwords, keys or tokens.");
});
