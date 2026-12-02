# Messenger design contract

Mode: redesign. Approved by the owner on 2026-12-01: direction C of four prototype captures, Messenger. The earlier Control Room direction C is superseded.

## Reference and intent

`reference/messenger-prototype.html` is the measurement reference. `messenger-desktop.png` and `messenger-phone.png` are prototype captures, not product screenshots. The explicit task requirements take precedence where they differ from the prototype (56 px avatars, 3 px selected ring, 26 px approval title, 48 px actions, 720/1100 px breakpoints, jobs closed initially).

The app should feel like chatting with people you know, phone first. Behavior, data, routes, permission checks, approval decisions, storage keys and API contracts are unchanged.

## Layout

A 66 px brand bar (61 px plus safe area on phones) has the product name and one round navigation menu. The team scrolls horizontally above a centered conversation, maximum 760 px. There is no left bot rail. Round 56 px identity avatars have white initials, names, Waiting/Working/Idle state, engine and last message. The selected avatar has a 3 px ring; arrow keys, Home and End navigate the tablist, with reversed arrow direction in Hebrew. Add is a dashed round button. Bot editing and deletion stay in the selected conversation's header menu; all existing tools and conversations remain available through All tools.

The header uses a 12 percent identity tint. Jobs are closed by default, opening the existing job cards in a desktop popover or phone sheet. Computer opens a floating 300 px card at the desktop end edge, 260 px between 721 and 1100 px, without moving the conversation. On phones it opens the existing full-screen inspector. Computer control, hand-off and expansion retain their existing actions.

Owner messages align to the end with indigo fill and white text; bot messages align to the start with surface fill and a 1 px line. Both use 20 px corners and 17 px text, with a small speaker label. Message direction remains automatic. Receipts remain quiet single lines and the away summary uses a soft pill.

Pending approvals and nonempty needs-you cards stack oldest first in a raised sheet immediately above the composer, with a count, amber Waiting for you eyebrow, 26 px title, labelled details and equal-width Deny and Allow controls at least 48 px high. Answers return to the existing receipt rendering. The composer stays at the bottom with safe-area padding. Long sheets and message lists scroll independently.

All other pages keep their structure and use the shared brand bar, tokens, type and controls. Existing chat cards, questions, connections, jobs, files, memory, planner, routines, skills, usage, rooms, templates, folder picker, dialogs, switches, tabs, toasts, notifications, voice, starter skills, ideas and safety states remain available.

## Tokens and typography

Light is default: app/inset #f4f2ff, surface #ffffff, raised #ebe7ff, hover #e4dfff, line #d9d4f2, ink #1b1740, muted #4b4670, faint #5f5a85, accent/focus/owner bubble #4338ca, white accent and owner text, signal #92400e on #fef3c7.

Dark remains selectable: app/inset #12101f, surface/code #1c1930, raised #272342, hover #302b50, line #37325c, ink #f1efff, muted #c3bde6, faint #b0a9d6, readable accent/focus #bdb5ff, filled controls and owner bubble #5b50e6 with white text, signal #fbbf24 on #2e2713. Separate text and fill tokens preserve contrast in dark mode. Success, warning and danger are distinct semantic colors checked in both themes.

Identity starts with Chief #4338ca, Inbox #0f766e, Builder #be185d and Local #1d4ed8; the existing remaining colors retain white-text contrast. Rubik Latin and Hebrew 400/500/600/700 are self-hosted. Body is 16 px; chat 17 px; names and headings 600 or 700. IBM Plex Mono is for receipts and code. Fields have 14 px corners, bubbles/cards 20 px, sheets 24 px, buttons are pills and avatars circles. Soft shadows are reserved for approval sheets, floating computers and popovers. No gradients, glass or network fonts.

## Accessibility and verification

Text contrast is at least 4.5:1. Focus is a visible 2 px ring. Menu and avatar navigation work with the keyboard. Phone targets are at least 44 px. Hebrew mirrors the layout and reduced-motion preferences suppress animation. No horizontal page scroll is allowed at any width. Empty, loading, error and success states retain plain language; loading placeholders end when data arrives.

Run frontend unit, TypeScript, lint, contrast and i18n checks, all browser acceptance scripts against the built static UI, backend SQLite tests, and mobile Jest/TypeScript. The authorized mobile scope is `mobile/src/lib/theme.ts` only, keeping its values in step with the web and preserving the existing drift checks. Additional native component, font and test changes present in the shared workspace are outside this contract; see the verification report for that unresolved scope discrepancy. The social image and icon remain unchanged.
