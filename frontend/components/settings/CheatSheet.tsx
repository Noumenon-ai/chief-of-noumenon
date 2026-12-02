"use client";
import { useT } from "@/lib/use-i18n";
import { SettingsCard } from "./SettingsCard";

const shortcuts = [
  ["/", "first.slash"], ["Escape", "first.escape"], ["Enter", "first.enter"],
  ["Shift + Enter", "first.newline"], ["Ctrl / Command + K", "first.commands"],
  ["Ctrl / Command + ,", "first.settings"],
] as const;
export function CheatSheet() {
  const t = useT();
  return <div className="min-w-0 space-y-6">
    <SettingsCard title={t("first.shortcuts")}>
      <dl className="divide-y divide-line">{shortcuts.map(([key, description]) => <div key={key} className="flex flex-wrap gap-x-4 gap-y-1 py-3">
        <dt className="font-mono text-sm">{key}</dt><dd className="min-w-0 text-sm text-muted">{t(description)}</dd>
      </div>)}</dl>
    </SettingsCard>
    <SettingsCard title={t("first.parts")}><ol className="list-decimal space-y-3 ps-5 text-sm">{[1, 2, 3, 4].map(i => <li key={i}>{t(`first.part${i}`)}</li>)}</ol></SettingsCard>
    <SettingsCard title={t("first.habits")}><ul className="list-disc space-y-3 ps-5 text-sm">{[1, 2, 3, 4, 5, 6].map(i => <li key={i}>{t(`first.habit${i}`)}</li>)}</ul></SettingsCard>
  </div>;
}
