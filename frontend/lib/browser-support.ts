// Tells a person on a browser that is too old, instead of showing a half-styled page.
//
// The stylesheet relies on CSS cascade layers and color-mix (Chrome and Edge 111, Firefox 113,
// Safari 16.2). A browser without them drops most of the styles silently, which looks like a
// broken app (seen on a real phone with Chrome 96). The notice uses inline styles only, so it
// shows correctly exactly where the stylesheet does not.

export const BROWSER_NOTICE_ID = "od-old-browser";

export const BROWSER_NOTICE_TEXT = {
  en: "This browser is too old to show Chief properly. Update Chrome, Edge, Firefox or Safari to a current version, then reload.",
  he: "הדפדפן הזה ישן מדי ואינו מציג את Chief כראוי. עדכנו את Chrome, Edge, Firefox או Safari לגרסה עדכנית וטענו מחדש.",
} as const;

/** True when the browser has what the stylesheet needs. */
export function browserSupported(probe: { layers: boolean; colorMix: boolean }): boolean {
  return probe.layers === true && probe.colorMix === true;
}

/** Hebrew when the saved or the browser language is Hebrew; English otherwise. */
export function noticeLanguage(saved: string | null | undefined, browser: string | null | undefined): "en" | "he" {
  const chosen = saved === "he" || saved === "en" ? saved : (browser ?? "");
  return /^(he|iw)\b/i.test(chosen) ? "he" : "en";
}

/** Inline styles for the notice: it must look right exactly where the stylesheet does not load. */
export const BROWSER_NOTICE_STYLE = {
  display: "none", background: "#fef3c7", color: "#1b1740", borderBottom: "2px solid #92400e", padding: "14px 16px",
  font: "16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif",
} as const;

// The notice is part of the page (app/layout.tsx renders it hidden) and this script only reveals
// it. A node inserted by script would be removed again when the app starts, as a hydration mismatch.
// Plain ES5 on purpose: it must run in the old browsers it is for. Must match the functions
// above (browser-support.test.mjs runs both against the same inputs).
export const BROWSER_SUPPORT_SCRIPT = `(function(){var ok=false;try{ok=typeof CSSLayerBlockRule!=="undefined"&&!!(window.CSS&&CSS.supports&&CSS.supports("color","color-mix(in srgb, red, red)"))}catch(e){}if(ok)return;var s=null;try{s=localStorage.getItem("od-language")}catch(e){}var c=(s==="he"||s==="en")?s:(navigator.language||"");var he=/^(he|iw)\\b/i.test(c);function show(){var n=document.getElementById("${BROWSER_NOTICE_ID}");if(!n)return;var parts=n.getElementsByTagName("span");for(var i=0;i<parts.length;i++){parts[i].style.display=(parts[i].getAttribute("lang")==="he")===he?"block":"none"}n.style.display="block"}if(document.getElementById("${BROWSER_NOTICE_ID}"))show();document.addEventListener("DOMContentLoaded",show);window.addEventListener("load",show)})();`;
