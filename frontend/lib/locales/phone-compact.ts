// The phone's compact message box: the "+" button that holds the tools which sit inline on a wider
// screen. English, with Hebrew; other languages fall back to English.
export const phoneCompactMessages = {
  "composer.more": "More tools",
  "composer.moreActive": "More tools (one is in use)",
} as const;

export const phoneCompactHebrew: Record<keyof typeof phoneCompactMessages, string> = {
  "composer.more": "כלים נוספים",
  "composer.moreActive": "כלים נוספים (אחד בשימוש)",
};
