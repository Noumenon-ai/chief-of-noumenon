# App language settings

The web interface offers English, German, Spanish, French, Italian, Japanese, Korean, Dutch, Polish, Brazilian Portuguese, Russian, Turkish, and Simplified Chinese. English is the default. The language picker is visible on sign-in and workspace recovery, first-run setup, in the chat header, and in Settings > General; choosing a language saves it in this browser and applies immediately. An older saved “system” choice is treated as English. Dates and numbers continue to use the browser's own formatting locale.

The shared catalog covers sign-in, the first-run guide's own copy and starter-agent templates (67 messages), chat and composer, sidebar, conversation search, common planner controls, approval cards and saved-rule controls, and team and room actions. An additional 85 messages cover selected General Settings and Planner copy, native Mac permission guidance, agent/team/skill/memory help, and routine access and safety notices. Other controls in those screens, nested engine setup, Apps and Marketplace forms, decision-log summaries, health-scan details, and text supplied by engines, agents, or the backend can still contain English. Missing catalog entries fall back to English.

Frontend lint, the Webpack production build, frontend .mjs tests, desktop tests, and the SQLite backend suite passed for earlier localization changes. This update has not been qualified on a live browser or packaged app. The full PostgreSQL suite remains unqualified.

Jobs controls and states use `frontend/lib/locales/jobs.ts` through the shared
catalog; missing translations use the existing English fallback.
The native phone's Job cards use the same English fallback catalog snapshot in
`mobile/src/lib/job-messages.ts`; native language selection is not yet present.

Folder picker and local-browser controls use `frontend/lib/locales/local-capabilities.ts` through the shared English fallback catalog.


Guided bot creation and rehearsal controls use
`frontend/lib/locales/bot-setup.ts` in the shared English fallback catalog.
The native phone uses the same messages in
`mobile/src/lib/bot-setup-messages.ts`; native language selection is unchanged.

The handed browser tab card, its receipt line and approval title, and the
Browser extension part of Settings > Devices use
`frontend/lib/locales/handed-tab.ts` (English and Hebrew; other languages use
the English fallback). The extension's own window has English and Hebrew in
`extension/_locales/`.

Away summary and Web Push controls use `frontend/lib/locales/attention.ts` with
the existing English fallback. The native phone carries the same fallback in
`mobile/src/lib/attention-messages.ts`. Stored source titles remain user data;
server push text is fixed generic English and never interpolates source content.

Standing-job controls use `frontend/lib/locales/roles.ts` with the existing
English fallback. The phone uses the matching `mobile/src/lib/role-messages.ts`
snapshot; its language selection remains unchanged.

One-tap connection copy uses `frontend/lib/locales/one-tap.ts` and the shared
English fallback, with Hebrew in the audit catalog. The phone uses matching
privacy and owner-browser text in `mobile/src/lib/bot-setup-messages.ts`.

Script routines (the proposal card in a conversation, the approval card, the
diff, the test run, the editor and the run history) use
`frontend/lib/locales/script-routines.ts` (English and Hebrew; other languages
use the English fallback). Schedules are put in words from the catalog, with
weekday names and run times formatted by the browser for the chosen language.
Pause reasons and refusals from the server, the bot's own description and a
script's output are shown as they are, in English or whatever the bot or the
script wrote.
