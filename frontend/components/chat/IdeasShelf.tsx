"use client";
import { useT } from "@/lib/use-i18n";
import { IDEA_KEYS, showIdeas } from "@/lib/first-ten-minutes";

export function IdeasShelf({ messageCount, typing, loading, onChoose }: {
  messageCount: number; typing: boolean; loading: boolean; onChoose: (text: string) => void;
}) {
  const t = useT();
  if (!showIdeas(messageCount, typing, loading)) return null;
  return <section aria-label={t("first.ideas")} className="w-full min-w-0 max-w-xl space-y-2">
    <h3 className="text-sm font-semibold">{t("first.ideas")}</h3>
    <div className="chat-starters">
      {IDEA_KEYS.map(key => <button type="button" key={key} className="min-h-11 max-w-full whitespace-normal break-words text-start" onClick={() => onChoose(t(key))}>{t(key)}</button>)}
    </div>
  </section>;
}
