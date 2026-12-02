"use client";
import Link from "next/link";
import { Menu as MenuIcon } from "lucide-react";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { withBase } from "@/lib/paths";
import { useT } from "@/lib/use-i18n";

export function BrandBar() {
  const t = useT();
  const destinations = [["/apps/", "palette.apps"], ["/tasks/", "messenger.tasks"], ["/settings/", "palette.settings"], ["/notifications/", "away.notifications"], ["/marketplace/", "messenger.marketplace"], ["/chat/", "messenger.chats"]];
  return <header className="brand-bar"><Link href="/chat/">Chief of Noumenon</Link><Menu trigger={<button type="button" className="brand-menu" aria-label={t("messenger.navigation")}><MenuIcon size={21} aria-hidden="true" /></button>}>
    {destinations.map(([href, label]) => <MenuItem key={href} onSelect={() => window.location.assign(withBase(href))}>{t(label)}</MenuItem>)}
  <MenuItem onSelect={() => { if (document.querySelector(".control-room")) window.dispatchEvent(new Event("messenger-tools")); else window.location.assign(withBase("/chat/")); }}>{t("header.allTools")}</MenuItem>
  </Menu></header>;
}
