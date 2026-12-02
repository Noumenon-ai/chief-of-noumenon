# Messenger design contract

Mode: redesign. Approved by the owner on 2026-12-01: direction C of four prototype captures, Messenger. The earlier Control Room direction C is superseded.

## Reference and intent

`reference/messenger-prototype.html` is the measurement reference. `messenger-desktop.png` and `messenger-phone.png` are prototype captures, not product screenshots. The explicit task requirements take precedence where they differ from the prototype (56 px avatars, 3 px selected ring, 26 px approval title, 48 px actions, 720/1100 px breakpoints, jobs closed initially).

The app should feel like chatting with people you know, phone first. Behavior, data, routes, permission checks, approval decisions, storage keys and API contracts are unchanged.

## Layout

A 66 px brand bar (61 px plus safe area on phones) has the product name and one round navigation menu. The team scrolls horizontally above a centered conversation, maximum 760 px (since 2026-12-01 the row shows the chiefs and a team panel sits beside the conversation: see Teams layout below). There is no left bot rail. Round 56 px identity avatars have white initials, names, Waiting/Working/Idle state, engine and last message. The selected avatar has a 3 px ring; arrow keys, Home and End navigate the tablist, with reversed arrow direction in Hebrew. Add is a dashed round button. Bot editing and deletion stay in the selected conversation's header menu; all existing tools and conversations remain available through All tools.

The header uses a 12 percent identity tint. Jobs are closed by default, opening the existing job cards in a desktop popover or phone sheet. Computer opens a floating 300 px card at the desktop end edge, 260 px between 721 and 1100 px, without moving the conversation. On phones it opens the existing full-screen inspector. Computer control, hand-off and expansion retain their existing actions.

Owner messages align to the end with indigo fill and white text; bot messages align to the start with surface fill and a 1 px line. Both use 20 px corners and 17 px text, with a small speaker label. Message direction remains automatic. Receipts remain quiet single lines and the away summary uses a soft pill.

Pending approvals and nonempty needs-you cards stack oldest first in a raised sheet immediately above the composer, with a count, amber Waiting for you eyebrow, 26 px title, labelled details and equal-width Deny and Allow controls at least 48 px high. Answers return to the existing receipt rendering. The composer stays at the bottom with safe-area padding. Long sheets and message lists scroll independently.

All other pages keep their structure and use the shared brand bar, tokens, type and controls. Existing chat cards, questions, connections, jobs, files, memory, planner, routines, skills, usage, rooms, templates, folder picker, dialogs, switches, tabs, toasts, notifications, voice, starter skills, ideas and safety states remain available.

## Teams layout (extension, owner's decision of 2026-12-01)

Mode: extend. The owner asked for several teams, each with its own chief, and decided this change to the Messenger layout on 2026-12-01. Every Messenger token, type and component style is kept; nothing else is restyled.

Over 1100 px the top row of round 56 px avatars shows the chiefs, one per team, with the team name under the chief's name. A chief shows a small amber dot (the signal token) when anything in its team is waiting for the owner. Bots in no team are reached through one extra circle at the end of the row labelled Solo, shown only when such bots exist. The add control at the end of the row is New team (a dashed round button with its label) followed by the existing dashed add-bot button.

Selecting a chief shows that team's bots in a side panel on the start side of the conversation: 220 px wide, round 40 px avatars, name, one-word state and last line, the chief first. Clicking a bot opens its chat; the chief's own chat is the default. Selecting Solo lists the bots in no team in the same panel. The conversation stays centred in the remaining space and keeps its 760 px maximum; the page column is 220 + 24 + 760 px.

From 721 to 1100 px the panel collapses to a 72 px strip of avatars with tooltips. Up to 720 px there is no side panel and no avatar row: see Phone layout below (the second avatar row decided on 2026-12-01 is superseded there). An owner with one team and no other bots sees the same structure: one chief on top, its bots in the panel.

The chiefs row and the panel are tablists with one tab stop each: arrow keys move and open (left and right mirror in Hebrew in the row; the panel uses up and down), with Home and End. Focus is the 2 px ring. Hebrew mirrors the panel to the other side. No horizontal page scroll at 320, 390, 900 and 1440 px. `frontend/tests/teams.browser.mjs` checks these rules.

## Phone layout (extension, owner's decision of 2026-12-02)

Mode: extend. The owner saw the two avatar rows on his phone (360 px wide) on 2026-12-02 and decided: no avatar row at all on phones; the bots and teams sit behind one control that opens on tap, so the chat has the whole phone screen. His words: "put them on the tab, but only when you click ... it's going to open, so you can see them. So the chat's going to be on top of all phone." This replaces the phone part of the Teams layout of 2026-12-01. Nothing changes above 720 px. Every Messenger token, type and component style is kept; nothing else is restyled.

Up to 720 px the chiefs row, the bots row and the panel are not shown in any state. The conversation header is right under the brand bar and its start side is the bot switcher: one control at least 44 px high with the open bot's 32 px avatar, the bot's name, under it the team name (or Solo) in 11 px muted text in the place of the engine line, and a small chevron. The engine stays in the header menu; a reconnecting note still shows beside the team name. A small amber dot (the signal token) on the avatar says that another bot, or a team, has something waiting for the owner; the open bot's own wait does not light it. Names truncate with an ellipsis. Its accessible name says what it is, which bot and which team. The header's end-side controls (jobs, Computer, the menu, the bell) are unchanged and the header stays one 54 px line; brand bar and header together take 115 px.

Pressing the switcher opens the standard bottom sheet titled Bots. It lists a section per team, the selected team first, headed by the team name, with the chief first and then the team's bots; then a Solo section when bots in no team exist. A bot row is the team panel's row: 40 px avatar, name, one-word state, last line, the amber dot when it waits; the open bot has the raised row and the 3 px ring. Pressing a bot opens its chat and closes the sheet. A team's options (rename, delete) are a 44 px button at its section header. Under the lists, full-width rows at least 44 px high: New team, Add bot, and the starter-team prompt when the app shows it. The sheet scrolls inside itself when it is long.

Escape and the close button close the sheet and focus returns to the switcher, also after a dialog opened from the sheet. Focus starts on the open bot's row; up, down, Home and End move through the rows of every section and Enter opens one. Focus is the 2 px ring. Hebrew mirrors the header and the sheet.

Also on phones: "Jump to latest" appears only when the owner scrolled up in a thread that has messages, never over an empty conversation, which starts at its greeting; the composer may use up to 62 percent of the height while the software keyboard is up and an approval sheet up to 70 percent. No horizontal page scroll at 320, 360 and 390 px. `frontend/tests/teams.browser.mjs` checks these rules at 320 and 390 px and at 360 x 640 and 390 x 844.

## Voice chat (extension, owner's decision of 2026-12-01)

Mode: extend. The owner approved a spoken conversation with one bot on 2026-12-01. Every Messenger token, type and component style is kept; nothing else is restyled.

The start control is a round 44 px ghost button with a waveform icon beside Send, shown only while the message box is empty and a message could be sent. During a call a call bar takes the composer's place on the same raised composer surface with 14 px corners: a five-bar level meter in the accent color, the state in 15 px 600 text, the elapsed time in tabular figures, then pill controls at least 44 px high (Mute, Show transcript, Voice options, and Hang up filled with the danger fill and white text). Up to 720 px the pills are round 44 px icon buttons that keep their accessible names. Voice options opens in place: two labelled selects with 14 px corners. Notes (waiting for an answer on screen, no voice on this device, a failed transcription) are plain 13 px muted sentences under the controls.

A spoken message carries a small waveform and the word Spoken beside the speaker label. An ended call is a quiet centred card with 20 px corners: waveform, Voice chat, its length, and the reason when it did not end by hanging up.

Focus is the 2 px ring; Escape hangs up; focus moves to Hang up when the call starts and back to the message box when it ends. Hebrew mirrors the bar. With reduced motion the meter does not move: it shows two fixed heights, quiet and hearing you. No horizontal page scroll at 320, 390 and 1440 px. `frontend/tests/voice-chat.browser.mjs` checks these rules.

## Pages (extension, owner's decision of 2026-12-01)

Mode: extend. The owner approved pages a bot builds for the owner on 2026-12-01, private first. Every Messenger token, type and component style is kept; nothing else is restyled.

In a conversation a saved page is a receipt line in the mono receipt style, then a raised card with 20 px corners: a document icon, the title in 14 px 600 text, the version in 12 px muted text, and a filled pill **Open** at least 44 px high. Once the page was saved again, the earlier card shows the muted words **Updated below** instead of the button.

An open page is a surface with a line border and 20 px corners. Its quiet header is 66 px high: the title in 15 px 600 text, a borderless version select in 12 px muted text under it, then ghost pill buttons (Chat on medium screens, Library, and a round close button). Under the header is one row with the standard switch, labelled Interactivity, and a 12 px muted line: "Filters, switches and live charts are off. Text and tables work." when off. Turning it on opens the standard small confirmation with three short sentences and Cancel and Turn on; a paired chat device sees the switch disabled. Library cards carry a small pill badge, Interactive (accent tint) or Scripts off (neutral). A raised note bar under the header says which older version is shown and offers Restore this version and Show the newest. A 11 px muted line at the bottom says the page was written by a bot and runs in a sealed frame. The page content is the bot's own, on a white surface by default, and is never styled by the app.

Over 1100 px the page is the large part and the conversation is a 400 px panel beside it; the chiefs row and the team panel are hidden while a page is open and return when it closes. From 721 to 1100 px the page takes the conversation's place and a Page button in the chat header brings it back after Chat. Up to 720 px the page covers the screen, with a 44 px close button; Escape closes it while focus is in the page's header (keys pressed inside the page stay inside it). The message box says Message about (title) while a page is open.

The Library is the standard side sheet: a card per page with the title, last update, version and size, and bordered pill buttons Open, Download .html, Rename and Delete (danger text). Rename is a small dialog with one field; Delete is the standard confirmation. Empty, loading and error states use the shared plain-language patterns.

Focus is the 2 px ring and lands on the page's title when it opens and back on the card's Open button when it closes. Hebrew mirrors the layout. Phone targets are at least 44 px. No horizontal scroll of the app at 320, 390, 900 and 1440 px; the page scrolls inside its own frame. `frontend/tests/pages.browser.mjs` checks these rules.

## Script routines (extension, owner's decision of 2026-12-01)

Mode: extend. The owner approved script routines on 2026-12-01. Every Messenger token, type and component style is kept; nothing else is restyled.

In a conversation a proposal is a receipt line in the mono receipt style, then a raised card with 20 px corners: a code-file icon, the name in 14 px 600 text, one line saying it waits for approval, the line count and size in 12 px muted text, and a filled pill **Read and decide** at least 44 px high. Once a newer proposal for the same routine exists, the earlier card shows the muted words **Replaced by a newer proposal below** instead of the button.

The approval card is the standard large dialog. From the top: an info banner saying that nothing runs until approval; a two-column list of facts (one column on phones) with Bot, Schedule in plain words with the next three run times in the owner's time zone, Network, and Limits; a section headed **The bot's own description** with a 12 px muted line saying it was written by the bot and not checked, and the text in a quote with a start-side line; then the script: a 14 px 600 heading, the line count and size, the SHA-256 in mono, and the code block. For a change, a section **What changes from the approved version** comes before the script, with the changed settings as a short list, the count of added and removed lines, and the diff block. The footer has a danger-filled pill **Reject** and a filled pill **Approve this script**; a paired chat device sees a muted line instead of the two buttons.

The code block uses the code surface, a line border and 12 px corners, 12 px mono text, right-aligned muted line numbers, and scrolls inside itself in both directions (at most about half the screen high); it is focusable and reads left to right in every language. In a diff an added line has a success tint and a plus sign, a removed line a danger tint and a minus sign, and long unchanged stretches fold into one muted line; the sign and a spoken word carry the meaning, not the tint alone.

In Routines, script routines are a section under the ordinary ones: a raised card per routine with the name, an accent **Script** badge, a status badge (Waiting for your approval, Approved, not tested yet, Off, On, Paused), the bot, the schedule and next run, a warning-coloured line when the app paused it, and one muted line with the saving, for example "42 runs, 1 woke the bot", and the last result. Bordered pill buttons follow: Read and decide (filled, only while a proposal waits), Test run, Run now, the switch **Run on schedule** (a pill with a small track and knob), Edit, History and Delete (danger text). A test run's output opens inside the card in the same code block. Edit is the large dialog with one mono text area and a confirmation before saving; History is the large dialog with a card per run and its output under a disclosure; Delete is the standard confirmation. Empty, loading and error states use the shared plain-language patterns.

Focus is the 2 px ring. Hebrew mirrors the layout. Phone targets are at least 44 px. No horizontal scroll of the app at 320, 390, 900 and 1440 px (the code block scrolls inside itself). `frontend/tests/script-routines.browser.mjs` checks these rules.

## Tokens and typography

Light is default: app/inset #f4f2ff, surface #ffffff, raised #ebe7ff, hover #e4dfff, line #d9d4f2, ink #1b1740, muted #4b4670, faint #5f5a85, accent/focus/owner bubble #4338ca, white accent and owner text, signal #92400e on #fef3c7.

Dark remains selectable: app/inset #12101f, surface/code #1c1930, raised #272342, hover #302b50, line #37325c, ink #f1efff, muted #c3bde6, faint #b0a9d6, readable accent/focus #bdb5ff, filled controls and owner bubble #5b50e6 with white text, signal #fbbf24 on #2e2713. Separate text and fill tokens preserve contrast in dark mode. Success, warning and danger are distinct semantic colors checked in both themes.

Identity starts with Chief #4338ca, Inbox #0f766e, Builder #be185d and Local #1d4ed8; the existing remaining colors retain white-text contrast. Rubik Latin and Hebrew 400/500/600/700 are self-hosted. Body is 16 px; chat 17 px; names and headings 600 or 700. IBM Plex Mono is for receipts and code. Fields have 14 px corners, bubbles/cards 20 px, sheets 24 px, buttons are pills and avatars circles. Soft shadows are reserved for approval sheets, floating computers and popovers. No gradients, glass or network fonts.

## Accessibility and verification

Text contrast is at least 4.5:1. Focus is a visible 2 px ring. Menu and avatar navigation work with the keyboard. Phone targets are at least 44 px. Hebrew mirrors the layout and reduced-motion preferences suppress animation. No horizontal page scroll is allowed at any width. Empty, loading, error and success states retain plain language; loading placeholders end when data arrives.

Run frontend unit, TypeScript, lint, contrast and i18n checks, all browser acceptance scripts against the built static UI, backend SQLite tests, and mobile Jest/TypeScript. The authorized mobile scope is `mobile/src/lib/theme.ts` only, keeping its values in step with the web and preserving the existing drift checks. Additional native component, font and test changes present in the shared workspace are outside this contract; see the verification report for that unresolved scope discrepancy. The social image and icon remain unchanged.
