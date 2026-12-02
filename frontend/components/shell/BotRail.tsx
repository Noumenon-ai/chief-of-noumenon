"use client";
import { StarterTeam } from "@/components/StarterTeam";
import Link from "next/link";
import { ChevronDown, MoreHorizontal, Plus, UserRound, UsersRound } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";
import type { Agent, Thread } from "@/lib/api";
import type { ChannelSnapshot } from "@/lib/control-room";
import { hasStarterTeam } from "@/lib/control-room";
import { identityVar, initialOf } from "@/lib/identity";
import { agentTarget } from "@/lib/sidebar";
import { SOLO, botsOf, entryBot, othersWaiting, sectionsOf, stepIndex, type Group, type GroupKey } from "@/lib/teams";
import { Avatar } from "@/components/ui/Avatar";
import { Dialog } from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { useMediaQuery } from "@/lib/use-media-query";
import { useT } from "@/lib/use-i18n";

type Groups = { teams: Group<Agent>[]; solo: Group<Agent> | null };
type State = "waiting" | "working" | "idle";

// Arrow keys, Home and End move through a tablist and open the tab they land on.
function navigate(event: KeyboardEvent<HTMLElement>, vertical: boolean) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
  const next = stepIndex(event.key, tabs.indexOf(document.activeElement as HTMLElement), tabs.length, document.documentElement.dir === "rtl", vertical);
  if (next === null) return;
  event.preventDefault();
  const tab = tabs[next];
  tab?.focus(); tab?.click();
  tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function stateOf(agent: Agent, threads: Thread[] | null, snapshots: Record<number, ChannelSnapshot>, waitingIds: readonly number[]): State {
  const chats = (threads ?? []).filter(thread => thread.agent_id === agent.id && !thread.archived_at);
  if (waitingIds.includes(agent.id) || chats.some(thread => snapshots[thread.id]?.waiting)) return "waiting";
  return chats.some(thread => snapshots[thread.id]?.working) ? "working" : "idle";
}

// The top row: one round avatar per team, showing its chief, then Solo for the
// bots in no team, then the controls that add a team or a bot.
export function TeamRow({ agents, threads, groups, selected, snapshots, onNew, onSelect, onNewAgent, onNewTeam }: {
  agents: Agent[] | null; threads: Thread[] | null; groups: Groups; selected: GroupKey | null;
  snapshots: Record<number, ChannelSnapshot>; onNew: (id?: number) => void; onSelect: (key: GroupKey) => void;
  onNewAgent?: () => void; onNewTeam?: () => void;
}) {
  const t = useT();
  const entries: Group<Agent>[] = [...groups.teams, ...(groups.solo ? [groups.solo] : [])];
  return <nav className="team-row" aria-label={t("teams.chiefs")}>
    <div className="bot-channels" role="tablist" aria-label={t("teams.chiefs")} aria-orientation="horizontal" onKeyDown={event => navigate(event, false)}>
      {agents === null && <p role="status">{t("common.loading")}</p>}
      {agents?.length === 0 && <p className="rail-empty">{t("sidebar.noAgentsTitle")}</p>}
      {entries.map((group, index) => {
        const solo = group.key === SOLO;
        const bot = entryBot(group, threads);
        const target = bot ? agentTarget(threads, bot.id) : null;
        const state: State = group.chief ? stateOf(group.chief, threads, snapshots, group.waitingIds) : "idle";
        const waiting = group.waiting || group.bots.some(member => stateOf(member, threads, snapshots, group.waitingIds) === "waiting");
        const title = solo ? t("teams.solo") : group.chief?.name ?? t("teams.noChief");
        const label = solo ? t("teams.soloHint") : group.chief ? t("teams.chiefOf", { name: group.chief.name, team: group.name }) : `${t("teams.noChief")}, ${group.name}`;
        const picture = solo ? <span className="solo-avatar" aria-hidden="true"><UserRound size={26} /></span>
          : group.chief ? <Avatar agentId={group.chief.id} name={group.chief.name} />
          : <span className="solo-avatar" aria-hidden="true">{initialOf(group.name)}</span>;
        const content = <>
          <span className={`channel-avatar ${state}`}>{picture}{waiting && <span className="team-dot" role="img" aria-label={t("teams.waiting")} />}</span>
          <span className="channel-copy">
            <strong dir="auto">{title}</strong>
            {!solo && <span className="channel-team" dir="auto">{group.name}</span>}
            {group.chief && <span className={`channel-state ${state}`}>{t(`messenger.${state}`)}</span>}
            {solo && <span className="channel-state">{t("teams.soloHint")}</span>}
          </span>
        </>;
        const props = {
          role: "tab", "aria-selected": selected === group.key, "aria-controls": "team-bots", "aria-label": label,
          "data-team": String(group.key), tabIndex: selected === group.key || (!entries.some(entry => entry.key === selected) && index === 0) ? 0 : -1,
          className: "bot-channel", style: { "--bot-color": group.chief ? identityVar(group.chief.id, group.chief.name) : "var(--accent)" } as CSSProperties,
        };
        return target?.kind === "thread"
          ? <Link key={group.key} {...props} href={`/chat?thread=${target.id}`} onClick={() => onSelect(group.key)}>{content}</Link>
          : <button key={group.key} type="button" {...props} onClick={() => { onSelect(group.key); if (bot) onNew(bot.id); }}>{content}</button>;
      })}
    </div>
    {onNewTeam && <button type="button" className="rail-add rail-add-team" aria-label={t("teams.newTeam")} title={t("teams.newTeam")} onClick={onNewTeam}><UsersRound size={22} aria-hidden="true" /><span className="rail-add-label">{t("teams.newTeam")}</span></button>}
    {onNewAgent && <button type="button" className="rail-add" aria-label={t("rail.addBot")} onClick={onNewAgent}><Plus size={24} aria-hidden="true" /><span className="sr-only">{t("rail.addBot")}</span></button>}
    {agents !== null && !hasStarterTeam(agents) && <StarterTeam />}
  </nav>;
}

// One bot of a group as a row: avatar, name, one-word state and last line. The
// team panel and the phone's Bots sheet show the same row.
function botRow(bot: Agent, group: Group<Agent>, threads: Thread[] | null, snapshots: Record<number, ChannelSnapshot>, t: ReturnType<typeof useT>) {
  const target = agentTarget(threads, bot.id);
  const state = stateOf(bot, threads, snapshots, group.waitingIds);
  const preview = target.kind === "thread" ? snapshots[target.id]?.preview : "";
  const chief = bot.id === group.chief?.id;
  const word = t(`messenger.${state}`);
  const content = <>
    <span className={`team-bot-avatar channel-avatar ${state}`}><Avatar agentId={bot.id} name={bot.name} />{state === "waiting" && <span className="team-dot" aria-hidden="true" />}</span>
    <span className="team-bot-copy">
      <strong dir="auto">{bot.name}</strong>
      <span className={`channel-state ${state}`}>{chief ? `${t("teams.chief")} · ${word}` : word}</span>
      {preview && <span className="team-bot-preview" dir="auto">{preview}</span>}
    </span>
  </>;
  return { target, state, word, content, label: `${bot.name}, ${chief ? `${t("teams.chief")}, ` : ""}${word}` };
}

// The phone has no avatar rows (owner's decision of 2026-12-02): the conversation
// header's start side is one button with the open bot and its team, and pressing it
// opens the Bots sheet with every team's bots, Solo, and the controls that add a
// team or a bot. Choosing a bot opens its chat, as in the team panel elsewhere.
export function BotSwitcher({ agents, threads, groups, selected, bot, title, warning, snapshots, onNew, onNewAgent, onNewTeam, onOptions }: {
  agents: Agent[] | null; threads: Thread[] | null; groups: Groups; selected: GroupKey | null;
  // The bot whose chat is open, or null for a plain chat or a room; `title` names those.
  bot: Pick<Agent, "id" | "name"> | null; title: string; warning?: string;
  snapshots: Record<number, ChannelSnapshot>; onNew: (id?: number) => void;
  onNewAgent?: () => void; onNewTeam?: () => void; onOptions?: (teamId: number) => void;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const next = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (open) {
      // Arrow keys work at once: focus starts on the open bot's row.
      const frame = requestAnimationFrame(() => sheet.current?.querySelector<HTMLElement>('.bot-sheet-bot[tabindex="0"]')?.focus());
      return () => cancelAnimationFrame(frame);
    }
    // A control in the sheet that opens another dialog: the sheet closes first and hands
    // focus back to the header button, so that dialog returns focus here when it closes.
    if (!next.current) return;
    const timer = window.setTimeout(() => { const run = next.current; next.current = null; button.current?.focus(); run?.(); }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);
  const then = (run: () => void) => { next.current = run; setOpen(false); };
  const sections = sectionsOf(groups, selected).map(group => ({ group, bots: botsOf(group, threads) }));
  const current = sections.find(section => section.group.key === selected)?.group ?? null;
  const inGroup = current !== null && bot !== null && current.bots.some(member => member.id === bot.id);
  const team = !inGroup ? null : current.key === SOLO ? t("teams.solo") : current.name;
  const name = bot?.name ?? title;
  const waits = othersWaiting(sections.map(({ group, bots }) => ({ waiting: group.waiting,
    waitingBots: bots.filter(member => stateOf(member, threads, snapshots, group.waitingIds) === "waiting").map(member => member.id) })), bot?.id ?? null);
  const listed = sections.flatMap(section => section.bots);
  const first = listed.some(member => member.id === bot?.id) ? bot?.id : listed[0]?.id;
  // Up and down, Home and End move through the bot rows of every section; Enter opens the row.
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(".bot-sheet-bot"));
    const index = rows.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const step = stepIndex(event.key, index, rows.length, false, true);
    if (step === null) return;
    event.preventDefault();
    rows[step]?.focus();
    rows[step]?.scrollIntoView({ block: "nearest" });
  };
  return <div className="chat-heading-identity bot-switcher">
    <Avatar agentId={bot?.id ?? null} name={bot?.name} />
    <div className="bot-switcher-copy">
      <h1 className="truncate text-lg font-semibold" title={title}>{name}</h1>
      <p className="truncate text-[11px] text-muted">
        {team !== null && <span className="bot-switcher-team" dir="auto">{team}</span>}
        {warning && <span className="ms-2 text-warning">{warning}</span>}
      </p>
    </div>
    <ChevronDown size={16} aria-hidden="true" />
    {waits && <span className="team-dot" aria-hidden="true" />}
    <button ref={button} type="button" className="bot-switcher-button" aria-haspopup="dialog" aria-expanded={open}
      aria-label={`${team !== null ? t("teams.bots.switch", { name, team: current?.key === SOLO ? team : t("teams.itemTeam", { team }) }) : t("teams.bots.switchPlain", { name })}${waits ? `. ${t("teams.bots.othersWaiting")}` : ""}`}
      onClick={() => setOpen(true)} />
    <Dialog open={open} onOpenChange={setOpen} title={t("teams.bots.title")} size="sm">
      <div ref={sheet} className="bot-sheet" onKeyDown={move}>
        {agents === null && <p role="status" className="team-panel-empty">{t("common.loading")}</p>}
        {agents?.length === 0 && <p className="team-panel-empty">{t("sidebar.noAgentsTitle")}</p>}
        {sections.map(({ group, bots }, index) => {
          const solo = group.key === SOLO;
          const label = solo ? t("teams.solo") : group.name;
          return <section key={group.key} className="bot-sheet-section" data-team={String(group.key)} aria-labelledby={`${id}-${index}`}>
            <div className="bot-sheet-head">
              <h3 id={`${id}-${index}`} dir="auto" title={solo ? t("teams.soloHint") : group.name}>{label}</h3>
              {onOptions && group.teamId !== null && <button type="button" className="team-options" aria-label={t("teams.optionsFor", { team: group.name })} title={t("teams.options")} onClick={() => { const teamId = group.teamId; if (teamId !== null) then(() => onOptions(teamId)); }}><MoreHorizontal size={18} aria-hidden="true" /></button>}
            </div>
            {bots.length === 0 ? <p className="team-panel-empty">{t("teams.emptyTeam")}</p> : <ul>
              {bots.map(member => {
                const row = botRow(member, group, threads, snapshots, t);
                const props = {
                  "aria-current": member.id === bot?.id ? "true" as const : undefined, "aria-label": row.label, "data-bot": String(member.id),
                  tabIndex: member.id === first ? 0 : -1, className: "team-bot bot-sheet-bot", style: { "--bot-color": identityVar(member.id, member.name) } as CSSProperties,
                };
                return <li key={member.id}>{row.target.kind === "thread"
                  ? <Link {...props} href={`/chat?thread=${row.target.id}`} onClick={() => setOpen(false)}>{row.content}</Link>
                  : <button type="button" {...props} onClick={() => { setOpen(false); onNew(member.id); }}>{row.content}</button>}</li>;
              })}
            </ul>}
          </section>;
        })}
        <div className="bot-sheet-actions">
          {onNewTeam && <button type="button" className="bot-sheet-action bot-sheet-new-team" onClick={() => then(onNewTeam)}><UsersRound size={20} aria-hidden="true" /><span>{t("teams.newTeam")}</span></button>}
          {onNewAgent && <button type="button" className="bot-sheet-action bot-sheet-add-bot" onClick={() => then(onNewAgent)}><Plus size={20} aria-hidden="true" /><span>{t("rail.addBot")}</span></button>}
          {agents !== null && !hasStarterTeam(agents) && <StarterTeam />}
        </div>
      </div>
    </Dialog>
  </div>;
}

// The selected team's bots, chief first: a side panel beside the conversation
// on a wide screen and a strip of avatars on a medium one. A phone has no panel:
// its bots are in the Bots sheet of the conversation header (BotSwitcher).
export function TeamBots({ group, threads, selected, snapshots, onNew, onOptions }: {
  group: Group<Agent> | null; threads: Thread[] | null; selected: number | null;
  snapshots: Record<number, ChannelSnapshot>; onNew: (id?: number) => void; onOptions?: () => void;
}) {
  const t = useT();
  const strip = useMediaQuery("(min-width: 721px) and (max-width: 1100px)", false);
  if (!group) return null;
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const solo = group.key === SOLO;
  const name = solo ? t("teams.solo") : group.name;
  const label = solo ? t("teams.soloHint") : t("teams.botsOf", { team: group.name });
  const bots = botsOf(group, threads);
  return <nav className="team-panel" aria-label={label} data-team={String(group.key)}>
    <div className="team-panel-head">
      <strong dir="auto" title={name}>{name}</strong>
      {onOptions && !solo && <button type="button" className="team-options" aria-label={t("teams.optionsFor", { team: group.name })} title={t("teams.options")} onClick={onOptions}><MoreHorizontal size={18} aria-hidden="true" /></button>}
    </div>
    {bots.length === 0 && <p className="team-panel-empty">{t("teams.emptyTeam")}</p>}
    <div id="team-bots" className="team-bots" role="tablist" aria-label={label} aria-orientation="vertical" onKeyDown={event => navigate(event, true)}>
      {bots.map((bot, index) => {
        const { target, word, content, label: rowLabel } = botRow(bot, group, threads, snapshots, t);
        const props = {
          role: "tab", "aria-selected": selected === bot.id, "aria-controls": "conversation", "aria-label": rowLabel,
          "data-bot": String(bot.id), tabIndex: selected === bot.id || (!bots.some(item => item.id === selected) && index === 0) ? 0 : -1,
          className: "team-bot", style: { "--bot-color": identityVar(bot.id, bot.name) } as CSSProperties,
        };
        const item: ReactElement = target.kind === "thread"
          ? <Link key={bot.id} {...props} href={`/chat?thread=${target.id}`}>{content}</Link>
          : <button key={bot.id} type="button" {...props} onClick={() => onNew(bot.id)}>{content}</button>;
        // The strip shows avatars only, so the name and state come as a tooltip there.
        return strip ? <Tooltip key={bot.id} content={`${bot.name} · ${word}`} side={rtl ? "left" : "right"}>{item}</Tooltip> : item;
      })}
    </div>
  </nav>;
}
