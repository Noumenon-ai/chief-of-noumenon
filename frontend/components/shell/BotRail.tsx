"use client";
import { StarterTeam } from "@/components/StarterTeam";
import Link from "next/link";
import { MoreHorizontal, Plus, UserRound, UsersRound } from "lucide-react";
import type { CSSProperties, KeyboardEvent, ReactElement } from "react";
import type { Agent, Thread } from "@/lib/api";
import type { ChannelSnapshot } from "@/lib/control-room";
import { hasStarterTeam } from "@/lib/control-room";
import { identityVar, initialOf } from "@/lib/identity";
import { agentTarget } from "@/lib/sidebar";
import { SOLO, botsOf, entryBot, stepIndex, type Group, type GroupKey } from "@/lib/teams";
import { Avatar } from "@/components/ui/Avatar";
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

// The selected team's bots, chief first: a side panel beside the conversation
// on a wide screen, a strip of avatars on a medium one and a second avatar row
// on a phone. Styling decides the shape; the markup is the same list.
export function TeamBots({ group, threads, selected, snapshots, onNew, onOptions }: {
  group: Group<Agent> | null; threads: Thread[] | null; selected: number | null;
  snapshots: Record<number, ChannelSnapshot>; onNew: (id?: number) => void; onOptions?: () => void;
}) {
  const t = useT();
  const phone = useMediaQuery("(max-width: 720px)", false);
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
    <div id="team-bots" className="team-bots" role="tablist" aria-label={label} aria-orientation={phone ? "horizontal" : "vertical"} onKeyDown={event => navigate(event, !phone)}>
      {bots.map((bot, index) => {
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
        const props = {
          role: "tab", "aria-selected": selected === bot.id, "aria-controls": "conversation", "aria-label": `${bot.name}, ${chief ? `${t("teams.chief")}, ` : ""}${word}`,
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
