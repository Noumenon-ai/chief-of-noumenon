"use client";

import { useState } from "react";
import type { Agent } from "@/lib/api";
import { collaboration } from "@/lib/collaboration";
import { MAX_TEAMS, TEAM_NAME_LIMIT, canAddTeam, canDeleteTeam, chiefCandidates, teamNameProblem, type Group } from "@/lib/teams";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, Input } from "@/components/ui/Input";
import { useT } from "@/lib/use-i18n";

type Groups = { teams: Group<Agent>[]; solo: Group<Agent> | null };
const RADIO = "flex min-h-11 items-center gap-2 text-sm";

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

// Name a team, then choose its chief: a bot that is in no team, or a new bot
// made through the usual bot form (the team is created once that bot is saved).
export function NewTeamDialog({ groups, max = MAX_TEAMS, onClose, onCreated, onNewBot }: {
  groups: Groups; max?: number; onClose: () => void;
  onCreated: (teamId: number, leadId: number, name: string) => void;
  onNewBot?: (teamName: string) => void;
}) {
  const t = useT();
  const candidates = chiefCandidates(groups);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"existing" | "new">(candidates.length > 0 ? "existing" : "new");
  const [chief, setChief] = useState<number | null>(candidates[0]?.id ?? null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = !canAddTeam(groups.teams.length, max);
  const problem = teamNameProblem(name, groups.teams.map(team => team.name));
  const ready = !full && problem === null && (mode === "new" ? !!onNewBot : chief !== null);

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

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }} title={t("teams.create.title")} description={t("teams.create.description")} size="sm" focusFirstField
      footer={<>
        <Button onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
        <Button variant="primary" className="team-create-submit" loading={busy} disabled={full} onClick={() => void submit()}>{busy ? t("teams.create.working") : mode === "new" ? t("teams.create.continue") : t("teams.create.submit")}</Button>
      </>}>
      <form className="team-create space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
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
      </form>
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
