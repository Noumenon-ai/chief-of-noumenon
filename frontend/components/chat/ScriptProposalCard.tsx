"use client";

import { FileCode2 } from "lucide-react";
import { useState } from "react";
import { formatBytes } from "@/lib/pages";
import type { ScriptProposalItem } from "@/lib/transcript";
import { useT } from "@/lib/use-i18n";
import { Button } from "@/components/ui/Button";
import { ScriptReviewDialog } from "./ScriptRoutines";

// A script routine a bot proposed (docs/SCRIPT_ROUTINES.md): a receipt line, then a card that opens the whole
// script for the owner to read and decide. Nothing in the conversation can approve it: no approval mode,
// saved rule or reply does. The name is the bot's text and is shown as text.
export function ScriptProposalCard({ item, agentName }: { item: ScriptProposalItem; agentName?: string | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const params = { lines: item.lineCount, size: formatBytes(item.sizeBytes) };
  return (
    <div className="flex flex-col gap-1.5" data-testid="script-proposal-item">
      <p className="approval-receipt break-words" dir="auto" data-testid="script-proposal-receipt">
        {t(item.change ? "scripts.card.receiptChange" : "scripts.card.receipt", { name: item.name })}
      </p>
      <article aria-label={t("scripts.card.label")} data-testid="script-proposal-card" data-routine-id={item.routineId}
        className="script-card flex flex-wrap items-center gap-3 rounded-card border border-line bg-raised p-3">
        <FileCode2 size={20} aria-hidden="true" className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="break-words text-sm font-semibold" dir="auto">{item.name}</p>
          <p className="text-xs">{t(item.change ? "scripts.card.change" : "scripts.card.new")}</p>
          <p className="text-xs text-muted">{t(item.needsNetwork ? "scripts.card.metaNetwork" : "scripts.card.meta", params)}</p>
        </div>
        {item.superseded
          ? <p className="text-xs text-muted" data-testid="script-proposal-superseded">{t("scripts.card.superseded")}</p>
          : (
            <Button variant="primary" className="min-h-11 min-w-11" aria-label={t("scripts.card.openNamed", { name: item.name })} onClick={() => setOpen(true)}>
              {t("scripts.card.open")}
            </Button>
          )}
      </article>
      {open && <ScriptReviewDialog routineId={item.routineId} agentName={agentName} onClose={() => setOpen(false)} routinesLink />}
    </div>
  );
}
