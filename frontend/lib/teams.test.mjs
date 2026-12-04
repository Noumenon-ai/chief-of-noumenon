import assert from "node:assert/strict";
import { test } from "node:test";
import { SOLO, botsOf, canAddTeam, canDeleteTeam, chiefCandidates, entryBot, freeTeamName, groupFor, groupsOf, othersWaiting, sectionsOf, stepIndex, teamNameProblem, templateErrorKey, templateLanding, templateLanguage, templateLimit, templatesOf } from "./teams.ts";

const bot = (id, name, archived_at = null) => ({ id, name, archived_at });
const agents = [bot(1, "Chief"), bot(2, "Inbox"), bot(3, "Insta"), bot(4, "Editor"), bot(5, "Loner"), bot(6, "Gone", "2026-11-01T00:00:00Z")];
const overview = {
  teams: [
    { id: 20, name: "Instagram", lead_agent_id: 3, position: 1, agent_ids: [4, 3, 6], waiting: 2, waiting_agent_ids: [4] },
    { id: 10, name: "Main", lead_agent_id: 1, position: 0, agent_ids: [1, 2], waiting: 0, waiting_agent_ids: [] },
  ],
  solo_agent_ids: [5], solo_waiting: 1, solo_waiting_agent_ids: [5],
};
const thread = (agent_id, updated_at, archived_at = null) => ({ agent_id, updated_at, archived_at });

test("teams come in display order, each with its chief first, and team-less bots form Solo", () => {
  const groups = groupsOf(overview, null, agents);
  assert.deepEqual(groups.teams.map(group => [group.key, group.name, group.chief?.name, group.bots.map(b => b.name), group.waiting]), [
    [10, "Main", "Chief", ["Chief", "Inbox"], false],
    [20, "Instagram", "Insta", ["Insta", "Editor"], true],
  ]);
  assert.deepEqual(groups.teams[1].waitingIds, [4]);
  assert.deepEqual([groups.solo.key, groups.solo.bots.map(b => b.name), groups.solo.waiting, groups.solo.waitingIds], [SOLO, ["Loner"], true, [5]]);
});

test("Solo is absent when every live bot is in a team, and a team may have no chief", () => {
  const groups = groupsOf({ ...overview, teams: [{ ...overview.teams[1], lead_agent_id: null, agent_ids: [1, 2, 3, 4, 5] }] }, null, agents);
  assert.equal(groups.solo, null);
  assert.equal(groups.teams[0].chief, null);
  assert.equal(entryBot(groups.teams[0], [thread(2, "2026-12-01T10:00:00Z")]).name, "Inbox");
});

test("a bot listed in two teams is shown in the first one only", () => {
  const twice = { ...overview, teams: [overview.teams[1], { ...overview.teams[0], agent_ids: [3, 4, 2] }] };
  const groups = groupsOf(twice, null, agents);
  assert.deepEqual(groups.teams.map(group => group.bots.map(b => b.id)), [[1, 2], [3, 4]]);
});

test("without the teams overview the older single team still gives the same structure", () => {
  const legacy = { team: { id: 7, name: "My team", lead_agent_id: 1 }, agents: [{ id: 2 }, { id: 1 }] };
  for (const missing of [null, undefined, {}, { teams: "no" }]) {
    const groups = groupsOf(missing, legacy, agents);
    assert.deepEqual(groups.teams.map(group => [group.key, group.name, group.chief.id, group.bots.map(b => b.id), group.waiting]), [[7, "My team", 1, [1, 2], false]]);
    assert.deepEqual(groups.solo.bots.map(b => b.id), [3, 4, 5]);
  }
  const none = groupsOf(null, { team: null, agents: [] }, agents);
  assert.deepEqual([none.teams, none.solo.bots.length], [[], 5]);
  assert.deepEqual(groupsOf(overview, null, null), { teams: [], solo: null }, "nothing is laid out before the bots are read");
  assert.deepEqual(groupsOf(overview, null, []).teams.map(group => [group.name, group.chief, group.bots]), [["Main", null, []], ["Instagram", null, []]], "a team with no bots is still a team");
});

test("the open bot decides the group; a room keeps the last group; the first team is the default", () => {
  const groups = groupsOf(overview, null, agents);
  assert.equal(groupFor(4, groups), 20);
  assert.equal(groupFor(1, groups, 20), 10);
  assert.equal(groupFor(5, groups, 10), SOLO);
  assert.equal(groupFor(null, groups, 20), 20);
  assert.equal(groupFor(null, groups, SOLO), SOLO);
  assert.equal(groupFor(null, groups), 10);
  assert.equal(groupFor(99, groups, 999), 10, "an unknown bot and a deleted team fall back to the first team");
  assert.equal(groupFor(null, { teams: [], solo: groups.solo }, 20), SOLO);
  assert.equal(groupFor(null, { teams: [], solo: null }, SOLO), null);
});

test("a group lists its chief first, then bots by latest activity, then by name", () => {
  const groups = groupsOf({ ...overview, teams: [{ ...overview.teams[1], agent_ids: [2, 5, 4, 1] }], solo_agent_ids: [] }, null, agents);
  const threads = [thread(4, "2026-12-01T09:00:00Z"), thread(2, "2026-12-01T08:00:00Z"), thread(5, "2026-12-01T10:00:00Z", "2026-12-01T11:00:00Z")];
  assert.deepEqual(botsOf(groups.teams[0], threads).map(b => b.name), ["Chief", "Editor", "Inbox", "Loner"]);
  assert.equal(entryBot(groups.teams[0], threads).name, "Chief");
  assert.deepEqual(botsOf(null, threads), []);
  assert.equal(entryBot(null, threads), null);
  const solo = groupsOf(overview, null, agents).solo;
  assert.equal(entryBot(solo, threads).name, "Loner");
});

test("arrow keys walk a row, wrap at the ends and mirror in a right-to-left interface", () => {
  assert.equal(stepIndex("ArrowRight", 0, 3, false), 1);
  assert.equal(stepIndex("ArrowLeft", 0, 3, false), 2);
  assert.equal(stepIndex("ArrowRight", 2, 3, false), 0);
  assert.equal(stepIndex("ArrowLeft", 0, 3, true), 1);
  assert.equal(stepIndex("ArrowRight", 0, 3, true), 2);
  assert.equal(stepIndex("Home", 2, 3, true), 0);
  assert.equal(stepIndex("End", 0, 3, false), 2);
  assert.equal(stepIndex("Enter", 0, 3, false), null);
  assert.equal(stepIndex("ArrowRight", 0, 0, false), null);
});

test("a vertical list uses up and down in both directions of writing", () => {
  for (const rtl of [false, true]) {
    assert.equal(stepIndex("ArrowDown", 0, 3, rtl, true), 1);
    assert.equal(stepIndex("ArrowUp", 0, 3, rtl, true), 2);
    assert.equal(stepIndex("ArrowRight", 0, 3, rtl, true), null);
    assert.equal(stepIndex("ArrowLeft", 0, 3, rtl, true), null);
    assert.equal(stepIndex("End", 0, 3, rtl, true), 2);
  }
});

test("a team name is one bounded line that no other team uses", () => {
  assert.equal(teamNameProblem("Instagram"), null);
  assert.equal(teamNameProblem("  Instagram  "), null);
  assert.equal(teamNameProblem("   "), "empty");
  assert.equal(teamNameProblem("x".repeat(80)), null);
  assert.equal(teamNameProblem("x".repeat(81)), "long");
  assert.equal(teamNameProblem("two\nlines"), "line");
  assert.equal(teamNameProblem("tab\there"), "line");
  assert.equal(teamNameProblem("instagram", ["Main", " Instagram "]), "taken");
  assert.equal(teamNameProblem("<script>alert(1)</script>"), null, "markup is only text; it is rendered as text");
});

test("only team-less bots can lead a new team, and the count stops at twelve", () => {
  const groups = groupsOf({ ...overview, solo_agent_ids: [5, 2], teams: [{ ...overview.teams[1], agent_ids: [1] }] }, null, agents);
  assert.deepEqual(chiefCandidates(groups).map(b => b.name), ["Editor", "Inbox", "Insta", "Loner"]);
  assert.deepEqual(chiefCandidates({ solo: null }), []);
  assert.equal(canAddTeam(11), true);
  assert.equal(canAddTeam(12), false);
  assert.equal(canAddTeam(2, 2), false);
});

test("only an empty team can be deleted", () => {
  const groups = groupsOf({ ...overview, teams: [...overview.teams, { id: 30, name: "Empty", lead_agent_id: null, position: 2, agent_ids: [], waiting: 0, waiting_agent_ids: [] }] }, null, agents);
  assert.deepEqual(groups.teams.map(canDeleteTeam), [false, false, true]);
  assert.equal(canDeleteTeam(groups.solo), false);
  assert.equal(canDeleteTeam(null), false);
});

test("the Bots sheet lists the selected group first, then the others in order", () => {
  const groups = groupsOf(overview, null, agents);
  const keys = selected => sectionsOf(groups, selected).map(group => group.key);
  assert.deepEqual(keys(10), [10, 20, SOLO]);
  assert.deepEqual(keys(20), [20, 10, SOLO]);
  assert.deepEqual(keys(SOLO), [SOLO, 10, 20]);
  assert.deepEqual(keys(null), [10, 20, SOLO], "with nothing selected the display order stays");
  assert.deepEqual(keys(99), [10, 20, SOLO], "an unknown selection changes nothing");
  assert.deepEqual(sectionsOf({ teams: [], solo: null }, null), []);
  assert.deepEqual(sectionsOf({ teams: groups.teams, solo: null }, 20).map(group => group.key), [20, 10], "no Solo section without team-less bots");
});

test("the bot switcher marks what waits anywhere but in the open chat", () => {
  const quiet = { waiting: false, waitingBots: [] };
  assert.equal(othersWaiting([quiet, { waiting: true, waitingBots: [4] }], 1), true, "a bot of another team waits");
  assert.equal(othersWaiting([{ waiting: true, waitingBots: [2] }, quiet], 1), true, "another bot of the same team waits");
  assert.equal(othersWaiting([{ waiting: true, waitingBots: [1] }, quiet], 1), false, "the open bot's own wait is on screen already");
  assert.equal(othersWaiting([{ waiting: true, waitingBots: [1, 2] }], 1), true);
  assert.equal(othersWaiting([{ waiting: false, waitingBots: [3] }], 1), true, "a bot seen waiting counts before the team says so");
  assert.equal(othersWaiting([quiet, { waiting: true, waitingBots: [] }], 1), true, "a team that waits without naming the bot");
  assert.equal(othersWaiting([{ waiting: true, waitingBots: [4] }], null), true, "a plain chat has no bot of its own");
  assert.equal(othersWaiting([quiet, quiet], 1), false);
  assert.equal(othersWaiting([], null), false);
});

const social = { id: "social-team", name: "Social team", description: "Plans and publishes.", will_not: ["Follow accounts automatically."], available: true, blocked: null,
  bots: [{ key: "chief", lead: true, name: "Social chief", title: "Chief", summary: "Splits the work.", approval_mode: "ask", starter_prompts: ["My goal is: ..."] },
    { key: "writer", lead: false, name: "Writer", title: "Writes", summary: "Drafts posts.", approval_mode: "ask", starter_prompts: ["Draft ..."] }] };

test("only well-formed team templates from the server are shown", () => {
  assert.deepEqual(templatesOf({ templates: [social] }), [social]);
  for (const broken of [null, {}, { templates: "x" }, { templates: [null, 7, {}, { ...social, bots: [] }, { ...social, will_not: [3] }, { ...social, name: 5 }, { ...social, available: "yes" }, { ...social, bots: [{ key: "x" }] }] }]) {
    assert.deepEqual(templatesOf(broken), []);
  }
});

test("template content is asked for in Hebrew only for a Hebrew interface", () => {
  assert.deepEqual(["he", "en", "es", "de", ""].map(templateLanguage), ["he", "en", "en", "en", "en"]);
});

test("the template's team name takes the next free number and stays within the limit", () => {
  assert.equal(freeTeamName("Social team", ["Main"]), "Social team");
  assert.equal(freeTeamName("Social team", ["social TEAM ", "Social team 2"]), "Social team 3");
  const long = freeTeamName("x".repeat(90), ["x".repeat(80)]);
  assert.equal(long.length, 80);
  assert.ok(long.endsWith(" 2"));
  assert.equal(teamNameProblem(long, ["x".repeat(80)]), null);
});

test("a template that does not fit says which limit, with its numbers", () => {
  assert.equal(templateLimit(social, { max_teams: 12, max_agents: 50 }), null);
  assert.deepEqual(templateLimit({ ...social, available: false, blocked: { error_code: "agent_limit", message: "" } }, { max_teams: 12, max_agents: 50 }), { key: "teams.template.limitBots", params: { count: 2, max: 50 } });
  assert.deepEqual(templateLimit({ ...social, available: false, blocked: { error_code: "team_limit", message: "" } }, { max_teams: 3 }), { key: "teams.create.limit", params: { max: 3 } });
  assert.deepEqual(templateLimit({ ...social, available: false, blocked: null }, undefined), { key: "teams.create.limit", params: { max: 12 } });
});

test("a refused creation maps to a message, and anything else to the general one", () => {
  assert.deepEqual(["team_limit", "agent_limit", "team_name_taken", "invalid_input", "lead_engine", "template_not_found", "boom", null, undefined].map(templateErrorKey),
    ["teams.create.limit", "teams.template.limitBots", "teams.name.taken", "teams.name.line", "teams.template.noEngine", "teams.template.gone", null, null, null]);
});

test("after creating from a template the owner lands on the chief with its first starter prompt", () => {
  const made = { team: { id: 9, name: "Social team", lead_agent_id: 31 }, template: { id: "social-team", bots: [{ key: "writer", agent_id: 32, lead: false, starter_prompts: ["Draft ..."] }, { key: "chief", agent_id: 31, lead: true, starter_prompts: ["  ", "My goal is: ..."] }] } };
  assert.deepEqual(templateLanding(made), { teamId: 9, leadId: 31, name: "Social team", starter: "My goal is: ...", bots: 2 });
  assert.deepEqual(templateLanding({ team: made.team }), { teamId: 9, leadId: 31, name: "Social team", starter: "", bots: 0 });
  assert.equal(templateLanding({ team: null }), null);
  assert.equal(templateLanding({ team: { id: 9, name: "x", lead_agent_id: null } }), null);
});
