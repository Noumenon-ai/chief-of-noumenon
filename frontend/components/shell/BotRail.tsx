"use client";
import { StarterTeam } from "@/components/StarterTeam";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { CSSProperties, KeyboardEvent } from "react";
import type { Agent, Thread } from "@/lib/api";
import type { ChannelSnapshot } from "@/lib/control-room";
import { channelOrder, engineName, hasStarterTeam } from "@/lib/control-room";
import { identityVar } from "@/lib/identity";
import { agentTarget } from "@/lib/sidebar";
import { Avatar } from "@/components/ui/Avatar";
import { useT } from "@/lib/use-i18n";

export function BotRail({ agents, threads, selected, snapshots, onNew, leadAgentId, onNewAgent }: {
  agents: Agent[] | null; threads: Thread[] | null; selected: number | null;
  snapshots: Record<number, ChannelSnapshot>; onNew: (id?: number) => void; leadAgentId: number | null;
  onNewAgent?: () => void; onEditAgent?: (agent: Agent) => void; onDeleteAgent?: (agent: Agent) => void;
}) {
  const t = useT();
  const ordered = channelOrder(agents, threads, leadAgentId);
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const index = tabs.indexOf(document.activeElement as HTMLElement);
    const rtl = document.documentElement.dir === "rtl";
    let next = index;
    if (event.key === "ArrowRight") next += rtl ? -1 : 1;
    else if (event.key === "ArrowLeft") next += rtl ? 1 : -1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const tab = tabs[(next + tabs.length) % tabs.length];
    tab?.focus(); tab?.click();
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  return <nav className="team-row" aria-label={t("rail.yourBots")}>
    <div className="bot-channels" role="tablist" aria-label={t("rail.yourBots")} aria-orientation="horizontal" onKeyDown={navigate}>
      {agents === null && <p role="status">{t("common.loading")}</p>}
      {agents?.length === 0 && <p className="rail-empty">{t("sidebar.noAgentsTitle")}</p>}
      {ordered.map((agent, index) => {
        const target = agentTarget(threads, agent.id);
        const chats = (threads ?? []).filter(thread => thread.agent_id === agent.id && !thread.archived_at);
        const state = chats.some(thread => snapshots[thread.id]?.waiting) ? "waiting" : chats.some(thread => snapshots[thread.id]?.working) ? "working" : "idle";
        const preview = target.kind === "thread" ? snapshots[target.id]?.preview : "";
        const content = <><span className={`channel-avatar ${state}`}><Avatar agentId={agent.id} name={agent.name} /></span><span className="channel-copy"><strong dir="auto">{agent.name}</strong><span className={`channel-state ${state}`}>{t(`messenger.${state}`)}</span><span className="channel-model">{engineName(agent.provider, agent.model)}</span>{preview && <span className="channel-preview" dir="auto">{preview}</span>}</span></>;
        const props = { role: "tab", "aria-selected": selected === agent.id, "aria-controls": "conversation", tabIndex: selected === agent.id || (!ordered.some(bot => bot.id === selected) && index === 0) ? 0 : -1, className: "bot-channel", style: { "--bot-color": identityVar(agent.id, agent.name) } as CSSProperties };
        return target.kind === "thread" ? <Link key={agent.id} {...props} href={`/chat?thread=${target.id}`}>{content}</Link> : <button key={agent.id} {...props} onClick={() => onNew(agent.id)}>{content}</button>;
      })}
    </div>
    {onNewAgent && <button type="button" className="rail-add" aria-label={t("rail.addBot")} onClick={onNewAgent}><Plus size={24} aria-hidden="true" /><span className="sr-only">{t("rail.addBot")}</span></button>}
    {agents !== null && !hasStarterTeam(agents) && <StarterTeam />}
  </nav>;
}
