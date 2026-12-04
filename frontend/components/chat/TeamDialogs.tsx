"use client";

import { useEffect, useRef, useState } from "react";
import { LayoutTemplate, ShieldCheck } from "lucide-react";
import type { Agent } from "@/lib/api";
import { collaboration } from "@/lib/collaboration";
import { MAX_TEAMS, TEAM_NAME_LIMIT, canAddTeam, canDeleteTeam, chiefCandidates, freeTeamName, teamNameProblem, templateErrorKey, templateLanding, templateLanguage, templateLimit, templatesOf, type Group, type TeamTemplate } from "@/lib/teams";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, Input } from "@/components/ui/Input";
import { Spinner } from "@/components/ui/Spinner";
import { useLocale, useT } from "@/lib/use-i18n";

type Groups = { teams: Group<Agent>[]; solo: Group<Agent> | null };
const RADIO = "flex min-h-11 items-center gap-2 text-sm";

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

// Name a team, then choose its chief: a bot that is in no team, or a new bot
// made through the usual bot form (the team is created once that bot is saved).
// Or start from a template: a ready-made team the server defines, created whole.
export function NewTeamDialog({ groups, max = MAX_TEAMS, onClose, onCreated, onNewBot }: {
  groups: Groups; max?: number; onClose: () => void;
  onCreated: (teamId: number, leadId: number, name: string, made?: { starter: string; bots: number }) => void;
  onNewBot?: (teamName: string) => void;
}) {
  const t = useT();
  const language = templateLanguage(useLocale());
  const candidates = chiefCandidates(groups);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"existing" | "new">(candidates.length > 0 ? "existing" : "new");
  const [chief, setChief] = useState<number | null>(candidates[0]?.id ?? null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "blank" is the form above; "templates" lists the server's templates; "template" is one of them.
  const [view, setView] = useState<"blank" | "templates" | "template">("blank");
  const [list, setList] = useState<{ state: "loading" | "failed" } | { state: "ready"; templates: TeamTemplate[]; limits?: Record<string, number> }>({ state: "loading" });
  const [chosen, setChosen] = useState<TeamTemplate | null>(null);
  const [teamName, setTeamName] = useState("");
  const loading = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => () => loading.current?.abort(), []);
  // Each step starts at its heading, for the keyboard and for a screen reader.
  useEffect(() => { if (view !== "blank") heading.current?.focus(); }, [view, chosen]);
  const taken = groups.teams.map(team => team.name);
  const full = !canAddTeam(groups.teams.length, max);
  const problem = teamNameProblem(name, taken);
  const ready = !full && problem === null && (mode === "new" ? !!onNewBot : chief !== null);
  const templateProblem = teamNameProblem(teamName, taken);
  const limit = chosen && list.state === "ready" ? templateLimit(chosen, list.limits) : null;

  async function submit() {
    setTouched(true);
    if (!ready) return;
    const clean = name.trim();
    if (mode === "new") { onNewBot?.(clean); return; }
    setBusy(true); setError(null);
    try {
      const made = await collaboration.createTeam(clean, chief!);
      if (made.team) onCreated(made.team.id, chief!, made.team.name);
    } catch (err) { setError(message(err, t("teams.error"))); }
    finally { setBusy(false); }
  }

  function loadTemplates() {
    loading.current?.abort();
    const controller = new AbortController();
    loading.current = controller;
    setError(null); setList({ state: "loading" }); setView("templates");
    // Trying again removes the button that was pressed; keep the focus in this step.
    heading.current?.focus();
    collaboration.teamTemplates(language, controller.signal).then(value => {
      if (!controller.signal.aborted) setList({ state: "ready", templates: templatesOf(value), limits: value?.limits });
    }).catch(() => { if (!controller.signal.aborted) setList({ state: "failed" }); });
  }

  function choose(template: TeamTemplate) {
    setChosen(template); setTeamName(freeTeamName(template.name, taken)); setError(null); setView("template");
  }

  async function createFromTemplate() {
    if (!chosen || limit || templateProblem || busy) return;
    setBusy(true); setError(null);
    try {
      const landing = templateLanding(await collaboration.createTeamFromTemplate(chosen.id, teamName.trim(), language));
      if (landing) onCreated(landing.teamId, landing.leadId, landing.name, { starter: landing.starter, bots: landing.bots });
      else setError(t("teams.template.error"));
    } catch (err) {
      const key = templateErrorKey((err as { code?: unknown } | null)?.code);
      setError(key ? t(key, { max: list.state === "ready" ? list.limits?.[key === "teams.create.limit" ? "max_teams" : "max_agents"] ?? max : max, count: chosen.bots.length }) : t("teams.template.error"));
    } finally { setBusy(false); }
  }

  const footer = view === "blank" ? <>
    <Button onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
    <Button variant="primary" className="team-create-submit" loading={busy} disabled={full} onClick={() => void submit()}>{busy ? t("teams.create.working") : mode === "new" ? t("teams.create.continue") : t("teams.create.submit")}</Button>
  </> : view === "templates" ? <>
    <Button className="team-template-back min-h-11" onClick={() => { loading.current?.abort(); setView("blank"); }}>{t("teams.template.back")}</Button>
  </> : <>
    <Button className="team-template-back min-h-11" disabled={busy} onClick={() => { setError(null); setView("templates"); }}>{t("teams.template.back")}</Button>
    <Button variant="primary" className="team-template-create min-h-11" loading={busy} disabled={!!limit || templateProblem !== null} onClick={() => void createFromTemplate()}>{busy ? t("teams.create.working") : t("teams.template.create")}</Button>
  </>;

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }} title={t("teams.create.title")} description={view === "blank" ? t("teams.create.description") : t("teams.template.chooseDescription")} size="sm" focusFirstField footer={footer}>
      {view === "blank" && <form className="team-create space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
        {full && <p role="alert" className="text-sm text-warning">{t("teams.create.limit", { max })}</p>}
        <Field label={t("teams.create.name")} error={touched && problem ? t(`teams.name.${problem}`) : undefined}>
          {props => <Input {...props} name="team-name" value={name} maxLength={TEAM_NAME_LIMIT + 1} autoComplete="off" dir="auto" disabled={busy || full} onChange={event => setName(event.target.value)} />}
        </Field>
        <fieldset className="space-y-1" disabled={busy || full}>
          <legend className="text-[13px] font-medium text-ink">{t("teams.create.chief")}</legend>
          <label className={RADIO}><input type="radio" name="team-chief-mode" value="existing" checked={mode === "existing"} disabled={candidates.length === 0} onChange={() => setMode("existing")} />{t("teams.create.existing")}</label>
          {mode === "existing" && candidates.length > 0 && (
            <select className="team-chief-select min-h-11 w-full rounded-field border border-line bg-inset px-3 text-sm text-ink" aria-label={t("teams.create.choose")} value={chief ?? ""} onChange={event => setChief(Number(event.target.value) || null)}>
              {candidates.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
            </select>
          )}
          {candidates.length === 0 && <p className="text-xs text-muted">{t("teams.create.noSolo")}</p>}
          {onNewBot && <label className={RADIO}><input type="radio" name="team-chief-mode" value="new" checked={mode === "new"} onChange={() => setMode("new")} />{t("teams.create.newBot")}</label>}
          {mode === "new" && onNewBot && <p className="text-xs text-muted">{t("teams.create.newBotHint")}</p>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="space-y-1 border-t border-line pt-4">
          <Button className="team-from-template min-h-11 w-full" disabled={busy} icon={<LayoutTemplate size={16} aria-hidden="true" />} onClick={loadTemplates}>{t("teams.template.start")}</Button>
          <p className="text-xs text-muted">{t("teams.template.startHint")}</p>
        </div>
      </form>}

      {view === "templates" && <section className="team-templates space-y-3" aria-labelledby="team-templates-title">
        <h3 id="team-templates-title" ref={heading} tabIndex={-1} className="text-[13px] font-medium text-ink outline-none">{t("teams.template.list")}</h3>
        {list.state === "loading" && <p role="status" className="team-templates-loading flex min-h-11 items-center gap-2 text-sm text-muted"><Spinner size={14} label="" />{t("teams.template.loading")}</p>}
        {list.state === "failed" && <div className="space-y-2">
          <p role="alert" className="text-sm text-danger">{t("teams.template.loadError")}</p>
          <Button className="team-templates-retry min-h-11" onClick={loadTemplates}>{t("teams.template.retry")}</Button>
        </div>}
        {list.state === "ready" && list.templates.length === 0 && <p className="text-sm text-muted">{t("teams.template.none")}</p>}
        {list.state === "ready" && list.templates.length > 0 && <ul className="space-y-2">
          {list.templates.map(template => <li key={template.id}>
            <button type="button" data-template={template.id} aria-label={t("teams.template.open", { name: template.name, count: template.bots.length })} onClick={() => choose(template)}
              className="team-template-card flex min-h-11 w-full cursor-pointer flex-col gap-1 rounded-field border border-line bg-inset px-3 py-3 text-start hover:bg-hover">
              <span className="flex w-full items-baseline justify-between gap-3">
                <strong className="min-w-0 break-words text-sm font-semibold text-ink">{template.name}</strong>
                <span className="shrink-0 text-xs text-muted">{t("teams.template.botCount", { count: template.bots.length })}</span>
              </span>
              <span className="break-words text-sm text-muted">{template.description}</span>
            </button>
          </li>)}
        </ul>}
      </section>}

      {view === "template" && chosen && <form className="team-template space-y-4" data-template={chosen.id} aria-labelledby="team-template-title" onSubmit={event => { event.preventDefault(); void createFromTemplate(); }}>
        <div className="space-y-1">
          <h3 id="team-template-title" ref={heading} tabIndex={-1} className="break-words text-sm font-semibold text-ink outline-none">{chosen.name}</h3>
          <p className="break-words text-sm text-muted">{chosen.description}</p>
        </div>
        {limit && <p role="alert" className="team-template-limit text-sm text-warning">{t(limit.key, limit.params)}</p>}
        <Field label={t("teams.create.name")} error={templateProblem ? t(`teams.name.${templateProblem}`) : undefined}>
          {props => <Input {...props} className="min-h-11" name="template-team-name" value={teamName} maxLength={TEAM_NAME_LIMIT + 1} autoComplete="off" dir="auto" disabled={busy || !!limit} onChange={event => setTeamName(event.target.value)} />}
        </Field>
        <section className="space-y-2" aria-labelledby="team-template-bots">
          <h4 id="team-template-bots" className="text-[13px] font-medium text-ink">{t("teams.template.bots")}</h4>
          <ul className="team-template-bots divide-y divide-line rounded-field border border-line bg-inset">
            {chosen.bots.map(bot => <li key={bot.key} data-bot={bot.key} className="px-3 py-2">
              <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="break-words font-semibold text-ink">{bot.name}</strong>{bot.lead && <span className="text-xs text-muted">{t("teams.chief")}</span>}</p>
              <p className="break-words text-sm text-muted">{bot.summary}</p>
            </li>)}
          </ul>
        </section>
        <section className="team-template-will-not space-y-2 rounded-field border border-line bg-inset px-3 py-3" aria-labelledby="team-template-will-not">
          <h4 id="team-template-will-not" className="flex items-center gap-2 text-[13px] font-semibold text-ink"><ShieldCheck size={16} aria-hidden="true" className="shrink-0" />{t("teams.template.willNot")}</h4>
          <ul className="list-disc space-y-1 ps-5 text-sm text-ink">
            {chosen.will_not.map(line => <li key={line} className="break-words">{line}</li>)}
          </ul>
          <p className="text-xs text-muted">{t("teams.template.asks")}</p>
        </section>
        {error && <p role="alert" className="team-template-error text-sm text-danger">{error}</p>}
      </form>}
    </Dialog>
  );
}

// Rename a team, or delete it once no bot is left in it.
export function TeamOptionsDialog({ group, groups, onClose, onChanged, onDeleted }: {
  group: Group<Agent>; groups: Groups; onClose: () => void; onChanged: (message: string) => void; onDeleted: (message: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState<"rename" | "delete" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = teamNameProblem(name, groups.teams.filter(team => team.key !== group.key).map(team => team.name));
  const deletable = canDeleteTeam(group);

  async function rename() {
    if (problem || group.teamId === null) return;
    setBusy("rename"); setError(null);
    try { await collaboration.renameTeam(group.teamId, name.trim()); onChanged(t("teams.rename.done")); }
    catch (err) { setError(message(err, t("teams.error"))); }
    finally { setBusy(null); }
  }
  async function remove() {
    if (group.teamId === null) return;
    setBusy("delete"); setError(null);
    try { await collaboration.deleteTeam(group.teamId); onDeleted(t("teams.delete.done")); }
    catch (err) { setError(message(err, t("teams.error"))); setConfirming(false); }
    finally { setBusy(null); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }} title={t("teams.optionsFor", { team: group.name })} size="sm" focusFirstField
      footer={<Button onClick={onClose} disabled={busy !== null}>{t("common.close")}</Button>}>
      <div className="team-options-body space-y-5">
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void rename(); }}>
          <Field label={t("teams.create.name")} error={problem ? t(`teams.name.${problem}`) : undefined}>
            {props => <Input {...props} name="team-name" value={name} maxLength={TEAM_NAME_LIMIT + 1} autoComplete="off" dir="auto" disabled={busy !== null} onChange={event => setName(event.target.value)} />}
          </Field>
          <Button type="submit" variant="primary" className="team-rename-save" loading={busy === "rename"} disabled={problem !== null || name.trim() === group.name}>{t("teams.rename.save")}</Button>
        </form>
        <section className="space-y-2 border-t border-line pt-4" aria-label={t("teams.delete")}>
          <p className="text-sm text-muted">{deletable ? t("teams.delete.body") : t("teams.delete.blocked")}</p>
          {!confirming
            ? <Button variant="danger" className="team-delete" disabled={!deletable || busy !== null} onClick={() => setConfirming(true)}>{t("teams.delete")}</Button>
            : <div className="space-y-2" role="group" aria-label={t("teams.delete.title", { name: group.name })}>
                <p className="text-sm font-medium">{t("teams.delete.title", { name: group.name })}</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setConfirming(false)} disabled={busy !== null}>{t("common.cancel")}</Button>
                  <Button variant="danger" className="team-delete-confirm" loading={busy === "delete"} onClick={() => void remove()}>{t("teams.delete.confirm")}</Button>
                </div>
              </div>}
        </section>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Dialog>
  );
}
