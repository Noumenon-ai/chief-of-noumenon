"use client";
import { useEffect, useState } from "react";
import type { Agent, Engine } from "@/lib/api";
import { collaboration, type TeamState } from "@/lib/collaboration";
import { useT } from "@/lib/use-i18n";
import { Button } from "@/components/ui/Button";

export function BotCreationChooser({ agents, engines, onDescribe, onTemplate, onForm }: {
  agents: Agent[]; engines: Engine[]; onDescribe?: (id: number) => void; onTemplate: () => void; onForm: () => void;
}) {
  const t = useT();
  const [team, setTeam] = useState<TeamState | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    collaboration.team().then(value => { if (live) { setTeam(value); setError(false); } }, () => { if (live) setError(true); });
    return () => { live = false; };
  }, [retry]);
  const lead = agents.find(a => a.id === team?.team?.lead_agent_id && !a.archived_at);
  const engine = engines.find(e => e.id === lead?.provider);
  const ready = !!(lead && ["claude", "codex"].includes(lead.provider) && team?.enabled && team.lead_ready.ok && engine?.available && engine.installed && engine.signed_in && onDescribe);
  return <section className="min-w-0 space-y-3" aria-label={t("rail.addBot")}>
    <p className="text-sm text-muted">{t("botSetup.help")}</p>
    {!team && !error && <p role="status">{t("botSetup.checking")}</p>}
    {error && <p role="alert">{t("botSetup.error")} <Button className="min-h-11" onClick={() => setRetry(n => n + 1)}>{t("botSetup.retry")}</Button></p>}
    <Button variant="primary" className="min-h-11 w-full" disabled={!ready} onClick={() => lead && onDescribe?.(lead.id)}>{t("botSetup.describe")}</Button>
    {team && !ready && <p className="text-sm text-muted">{t("botSetup.noLead")} {engine?.reason || team.lead_ready.reason}</p>}
    <Button className="min-h-11 w-full" onClick={onTemplate}>{t("botSetup.template")}</Button>
    <Button className="min-h-11 w-full" onClick={onForm}>{t("botSetup.form")}</Button>
  </section>;
}
