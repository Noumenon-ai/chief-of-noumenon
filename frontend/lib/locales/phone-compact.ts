// The phone's compact message box: the "+" button that holds the tools which sit inline on a wider
// screen. English, with Hebrew; other languages fall back to English.
export const phoneCompactMessages = {
  "composer.more": "More tools",
  "composer.moreActive": "More tools (one is in use)",
  "chat.historyHintPhone": "History stays on this computer. Attach images or text files with the plus button, or paste them into the message box.",
} as const;

export const phoneCompactHebrew: Record<keyof typeof phoneCompactMessages, string> = {
  "composer.more": "כלים נוספים",
  "composer.moreActive": "כלים נוספים (אחד בשימוש)",
  "chat.historyHintPhone": "ההיסטוריה נשמרת במחשב הזה. אפשר לצרף תמונות או קובצי טקסט בכפתור הפלוס, או להדביק אותם בתיבת ההודעה.",
};
