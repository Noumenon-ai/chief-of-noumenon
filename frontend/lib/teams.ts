// Several teams, each with its own chief: which group the open bot belongs to,
// which bots a group shows, and the keyboard steps for the avatar rows.
// Pure rules, shared by the chiefs row, the team panel and the new-team dialog.

export const MAX_TEAMS = 12;
export const TEAM_NAME_LIMIT = 80;
export const SOLO = "solo" as const;

export type TeamSummary = {
  id: number; name: string; lead_agent_id: number | null; position: number; agent_ids: number[];
  waiting: number; waiting_agent_ids: number[]; lead_ready?: { ok: boolean; reason?: string | null };
};
export type TeamsOverview = {
  enabled?: boolean; limits?: Record<string, number>; teams: TeamSummary[];
  solo_agent_ids: number[]; solo_waiting: number; solo_waiting_agent_ids: number[];
};
export type GroupKey = number | typeof SOLO;
type Bot = { id: number; name: string; archived_at: string | null };
type ThreadLike = { agent_id?: number | null; updated_at: string; archived_at: string | null };
type LegacyTeam = { team: { id: number; name?: string; lead_agent_id: number | null } | null; agents: readonly { id: number }[] } | null;

export type Group<T extends Bot> = {
  key: GroupKey; teamId: number | null; name: string; chief: T | null; bots: T[]; waiting: boolean; waitingIds: number[];
};

function isOverview(value: unknown): value is TeamsOverview {
  return !!value && typeof value === "object" && Array.isArray((value as TeamsOverview).teams);
}

// The owner's groups in display order: one per team (chief first), then the
// bots in no team. With no overview (an older server) the one team the older
// route describes is used, so the same structure still shows.
export function groupsOf<T extends Bot>(overview: unknown, legacy: LegacyTeam, agents: readonly T[] | null): { teams: Group<T>[]; solo: Group<T> | null } {
  // Until the bots are read there is nothing to lay out: no team is shown without its chief.
  if (agents === null) return { teams: [], solo: null };
  const live = agents.filter(agent => !agent.archived_at);
  const byId = new Map(live.map(agent => [agent.id, agent]));
  const summaries: TeamSummary[] = isOverview(overview)
    ? [...overview.teams].sort((a, b) => a.position - b.position || a.id - b.id)
    : legacy?.team ? [{ id: legacy.team.id, name: legacy.team.name ?? "", lead_agent_id: legacy.team.lead_agent_id, position: 0,
        agent_ids: legacy.agents.map(agent => agent.id), waiting: 0, waiting_agent_ids: [] }] : [];
  const taken = new Set<number>();
  const teams = summaries.map(team => {
    const bots = team.agent_ids.map(id => byId.get(id)).filter((bot): bot is T => !!bot && !taken.has(bot.id));
    bots.sort((a, b) => Number(b.id === team.lead_agent_id) - Number(a.id === team.lead_agent_id));
    for (const bot of bots) taken.add(bot.id);
    return { key: team.id, teamId: team.id, name: team.name, chief: bots.find(bot => bot.id === team.lead_agent_id) ?? null, bots,
      waiting: team.waiting > 0, waitingIds: team.waiting_agent_ids ?? [] } satisfies Group<T>;
  });
  const alone = live.filter(bot => !taken.has(bot.id));
  const solo: Group<T> | null = alone.length === 0 ? null : {
    key: SOLO, teamId: null, name: "", chief: null, bots: alone,
    waiting: isOverview(overview) && overview.solo_waiting > 0, waitingIds: isOverview(overview) ? overview.solo_waiting_agent_ids ?? [] : [],
  };
  return { teams, solo };
}

// The group of the bot whose chat is open. A room or a plain chat has no bot,
// so the group last looked at stays; with nothing to go on it is the first one.
export function groupFor<T extends Bot>(agentId: number | null, groups: { teams: Group<T>[]; solo: Group<T> | null }, last: GroupKey | null = null): GroupKey | null {
  if (agentId !== null) {
    const team = groups.teams.find(group => group.bots.some(bot => bot.id === agentId));
    if (team) return team.key;
    if (groups.solo?.bots.some(bot => bot.id === agentId)) return SOLO;
  }
  if (last === SOLO ? groups.solo : groups.teams.some(group => group.key === last)) return last;
  return groups.teams[0]?.key ?? (groups.solo ? SOLO : null);
}

// The bots a group lists: its chief first, then the others by latest activity and name.
export function botsOf<T extends Bot>(group: Group<T> | null, threads: readonly ThreadLike[] | null): T[] {
  if (!group) return [];
  const activity = new Map<number, number>();
  for (const thread of threads ?? []) if (thread.agent_id && !thread.archived_at) activity.set(thread.agent_id, Math.max(activity.get(thread.agent_id) ?? 0, Date.parse(thread.updated_at) || 0));
  return [...group.bots].sort((a, b) => Number(b.id === group.chief?.id) - Number(a.id === group.chief?.id)
    || (activity.get(b.id) ?? 0) - (activity.get(a.id) ?? 0) || a.name.localeCompare(b.name));
}

// The bot a group opens with: the chief's chat by default, else the first bot listed.
export function entryBot<T extends Bot>(group: Group<T> | null, threads: readonly ThreadLike[] | null): T | null {
  return group ? group.chief ?? botsOf(group, threads)[0] ?? null : null;
}

// One arrow-key step in a row or list of `count` items. Left and right swap in
// a right-to-left interface; a vertical list uses up and down. Returns the next
// index, or null when the key is not a navigation key.
export function stepIndex(key: string, index: number, count: number, rtl: boolean, vertical = false): number | null {
  if (count === 0) return null;
  let next = index;
  if (key === "Home") next = 0;
  else if (key === "End") next = count - 1;
  else if (vertical ? key === "ArrowDown" : key === (rtl ? "ArrowLeft" : "ArrowRight")) next = index + 1;
  else if (vertical ? key === "ArrowUp" : key === (rtl ? "ArrowRight" : "ArrowLeft")) next = index - 1;
  else return null;
  return (next + count) % count;
}

// Why a team name is refused, or null when it is fine. The server checks again.
export function teamNameProblem(value: string, taken: readonly string[] = []): "empty" | "long" | "line" | "taken" | null {
  const name = value.trim();
  if (!name) return "empty";
  if (name.length > TEAM_NAME_LIMIT) return "long";
  if ([...name].some(char => char.charCodeAt(0) < 32)) return "line";
  if (taken.some(other => other.trim().toLowerCase() === name.toLowerCase())) return "taken";
  return null;
}

// Live bots that may lead a new team: the ones in no team.
export function chiefCandidates<T extends Bot>(groups: { solo: Group<T> | null }): T[] {
  return [...(groups.solo?.bots ?? [])].sort((a, b) => a.name.localeCompare(b.name));
}

export function canAddTeam(count: number, max: number = MAX_TEAMS): boolean {
  return count < max;
}

// A team can be deleted only when no bot is left in it; the server also refuses running work.
export function canDeleteTeam<T extends Bot>(group: Group<T> | null): boolean {
  return !!group && group.teamId !== null && group.bots.length === 0;
}

// The phone's Bots sheet lists the groups as sections: the selected one first,
// then the others in their display order, Solo last unless it is the selected one.
export function sectionsOf<T extends Bot>(groups: { teams: Group<T>[]; solo: Group<T> | null }, selected: GroupKey | null): Group<T>[] {
  const all = [...groups.teams, ...(groups.solo ? [groups.solo] : [])];
  return [...all.filter(group => group.key === selected), ...all.filter(group => group.key !== selected)];
}

// The phone's bot switcher shows a dot when something waits for the owner anywhere
// but in the open chat: a bot other than the current one is waiting, or a group
// says something waits without naming the bot. `waitingBots` are the bots of a
// group known to be waiting; the current bot's own wait is on screen already.
export function othersWaiting(groups: readonly { waiting: boolean; waitingBots: readonly number[] }[], current: number | null): boolean {
  return groups.some(group => group.waitingBots.some(id => id !== current) || (group.waiting && group.waitingBots.length === 0));
}

// Team templates (docs/TEAMS.md): ready-made teams the server defines. The client
// names one by id; the bots, their instructions and their settings never come from here.
export type TeamTemplateBot = { key: string; lead: boolean; name: string; title: string; summary: string; approval_mode: string; starter_prompts: string[] };
export type TeamTemplate = {
  id: string; name: string; description: string; will_not: string[]; bots: TeamTemplateBot[];
  available: boolean; blocked: { error_code: string; message: string } | null;
};
export type TeamTemplateList = { templates: TeamTemplate[]; limits?: Record<string, number>; teams?: number; agents?: number };
export type TemplateTeam = { id: string; bots: { key: string; agent_id: number; lead: boolean; starter_prompts: string[] }[] };

const text = (value: unknown): value is string => typeof value === "string";
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);

// Only a well-formed template is shown: anything else from the server is dropped, never guessed at.
export function templatesOf(value: unknown): TeamTemplate[] {
  const rows = value && typeof value === "object" ? (value as { templates?: unknown }).templates : null;
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is TeamTemplate => !!row && typeof row === "object" && text(row.id) && text(row.name) && text(row.description)
    && texts(row.will_not) && typeof row.available === "boolean" && Array.isArray(row.bots) && row.bots.length > 0
    && row.bots.every((bot: unknown) => !!bot && typeof bot === "object" && text((bot as TeamTemplateBot).key) && text((bot as TeamTemplateBot).name)
      && text((bot as TeamTemplateBot).summary) && typeof (bot as TeamTemplateBot).lead === "boolean"));
}

// The language template content is asked for: Hebrew for a Hebrew interface, English otherwise.
export function templateLanguage(locale: string): "en" | "he" {
  return locale === "he" ? "he" : "en";
}

// The template's own team name, or "Name 2", "Name 3"... when a team already has it.
export function freeTeamName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map(name => name.trim().toLowerCase()));
  const fitted = (suffix: string) => base.trim().slice(0, TEAM_NAME_LIMIT - suffix.length).trimEnd() + suffix;
  let name = fitted(""), number = 1;
  while (used.has(name.toLowerCase())) name = fitted(` ${++number}`);
  return name;
}

// Why a template cannot be created now, as a message key with its numbers; null when it can.
export function templateLimit(template: TeamTemplate, limits: Record<string, number> | undefined): { key: "teams.create.limit" | "teams.template.limitBots"; params: Record<string, number> } | null {
  if (template.available) return null;
  if (template.blocked?.error_code === "agent_limit") return { key: "teams.template.limitBots", params: { count: template.bots.length, max: limits?.max_agents ?? 0 } };
  return { key: "teams.create.limit", params: { max: limits?.max_teams ?? MAX_TEAMS } };
}

// The message key for a refused creation; null means the general one.
export function templateErrorKey(code: unknown): "teams.create.limit" | "teams.template.limitBots" | "teams.name.taken" | "teams.name.line" | "teams.template.noEngine" | "teams.template.gone" | null {
  switch (code) {
    case "team_limit": return "teams.create.limit";
    case "agent_limit": return "teams.template.limitBots";
    case "team_name_taken": return "teams.name.taken";
    case "invalid_input": return "teams.name.line";
    case "lead_engine": return "teams.template.noEngine";
    case "template_not_found": return "teams.template.gone";
    default: return null;
  }
}

// Where the owner lands after creating: the new team's chief, with its first starter prompt ready to edit.
export function templateLanding(state: { team: { id: number; name: string; lead_agent_id: number | null } | null; template?: TemplateTeam | null }): { teamId: number; leadId: number; name: string; starter: string; bots: number } | null {
  const team = state.team;
  if (!team || team.lead_agent_id === null) return null;
  const chief = state.template?.bots.find(bot => bot.agent_id === team.lead_agent_id);
  const starter = chief?.starter_prompts.find(prompt => typeof prompt === "string" && prompt.trim()) ?? "";
  return { teamId: team.id, leadId: team.lead_agent_id, name: team.name, starter, bots: state.template?.bots.length ?? 0 };
}
