"use client";

import { FileText } from "lucide-react";
import { formatBytes } from "@/lib/pages";
import type { PageItem } from "@/lib/transcript";
import { useT } from "@/lib/use-i18n";
import { Button } from "@/components/ui/Button";

// A page a bot built or updated (docs/PAGES.md): a receipt line for the save, then a card with the title
// and Open. Once the page was saved again further down, the earlier card only says so: the newest card
// opens the newest version. The title is the bot's text and is shown as text.
export function PageCard({ item, onOpen }: { item: PageItem; onOpen?: (pageId: number, title: string, opener: HTMLElement | null) => void }) {
  const t = useT();
  const params = { title: item.title, version: item.version, size: formatBytes(item.sizeBytes) };
  return (
    <div className="flex flex-col gap-1.5" data-testid="page-item">
      <p className="approval-receipt break-words" dir="auto" data-testid="page-receipt">
        {t(item.action === "updated" ? "pages.receipt.updated" : "pages.receipt.created", params)}
      </p>
      <article aria-label={t("pages.card.label")} data-testid="page-card" data-page-id={item.pageId}
        className="page-card flex flex-wrap items-center gap-3 rounded-card border border-line bg-raised p-3">
        <FileText size={20} aria-hidden="true" className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="break-words text-sm font-semibold" dir="auto">{item.title}</p>
          <p className="text-xs text-muted">{t("pages.card.version", { version: item.version })}</p>
        </div>
        {item.superseded
          ? <p className="text-xs text-muted" data-testid="page-superseded">{t("pages.card.updatedBelow")}</p>
          : onOpen && (
            <Button variant="primary" className="min-h-11 min-w-11" aria-label={t("pages.card.openNamed", { title: item.title })}
              onClick={event => onOpen(item.pageId, item.title, event.currentTarget)}>
              {t("pages.card.open")}
            </Button>
          )}
      </article>
    </div>
  );
}
