import { AuthGate } from "@/components/AuthGate";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { CheatSheet } from "@/components/settings/CheatSheet";
export const metadata = { title: "Cheat sheet · Chief of Noumenon" };
export default function CheatSheetPage() {
  return <AuthGate><SettingsShell><CheatSheet /></SettingsShell></AuthGate>;
}
