import { firstMessages, firstHebrew } from "./locales/first-ten-minutes.ts";
import { oneTapMessages } from "./locales/one-tap.ts";
import { roleMessages } from "./locales/roles.ts";
import { attentionMessages } from "./locales/attention.ts";
// Shared interface messages. Missing catalog entries fall back to English.
// Keys are surface.name; placeholders such as {name} are filled at runtime. Locale modules contain data only.
import { upstreamEnglish } from "./locales/upstream-extra.ts";
import { auditHebrew } from "./locales/audit-he.ts";
import { he } from "./locales/he.ts";
import { de } from "./locales/de.ts";
import { fr } from "./locales/fr.ts";
import { it } from "./locales/it.ts";
import { ja } from "./locales/ja.ts";
import { ko } from "./locales/ko.ts";
import { nl } from "./locales/nl.ts";
import { pl } from "./locales/pl.ts";
import { pt } from "./locales/pt.ts";
import { ru } from "./locales/ru.ts";
import { tr } from "./locales/tr.ts";
import { zh } from "./locales/zh.ts";
import { agentTeamMessages } from "./locales/agent-team-extra.ts";
import { knowledgeRoutinesMessages } from "./locales/knowledge-routines-extra.ts";
import { chatAppsMessages } from "./locales/chat-apps-extra.ts";
import { appSettingsMessages } from "./locales/app-settings-extra.ts";

import { localCapabilityMessages } from "./locales/local-capabilities.ts";
import { jobMessages } from "./locales/jobs.ts";

import { botSetupMessages } from "./locales/bot-setup.ts";
import { handedTabMessages, handedTabHebrew } from "./locales/handed-tab.ts";
import { teamsMessages, teamsHebrew } from "./locales/teams.ts";
import { voiceChatMessages, voiceChatHebrew } from "./locales/voice-chat.ts";
import { pagesMessages, pagesHebrew } from "./locales/pages.ts";
import { scriptRoutinesMessages, scriptRoutinesHebrew } from "./locales/script-routines.ts";
import { phoneCompactMessages, phoneCompactHebrew } from "./locales/phone-compact.ts";

export const en = {
  ...firstMessages,
  ...oneTapMessages,
  ...roleMessages,
  ...botSetupMessages,
  ...attentionMessages,
  ...jobMessages,
  ...localCapabilityMessages,
  ...handedTabMessages,
  ...teamsMessages,
  ...voiceChatMessages,
  ...pagesMessages,
  ...scriptRoutinesMessages,
  ...phoneCompactMessages,
  "updates.available": "Update available",
  "voice.browserPrivacy": "Browser voice typing sends audio to your browser maker: Google in Chrome. Other browsers choose their own processor.",
  "voice.browserFallback": "Browser voice typing is unavailable. Using transcription on your computer; keep speaking.",
  "voice.finishing": "Finishing voice typing…",
  "voice.language": "Voice language",
  "voice.auto": "Auto",
  "voice.record": "Record voice",
  "voice.recording": "Recording. Send to finish and send, or stop to edit.",
  "voice.stop": "Stop recording",
  "voice.opening": "Opening microphone…",
  "voice.transcribing": "Transcribing locally…",
  "notifications.countOne": "1 unread notification",
  "notifications.countMany": "{count} unread notifications",
  "audit.name": "Name",
  "audit.turns": "Turns",
  "audit.input": "Input",
  "audit.output": "Output",
  "audit.cost": "Estimated cost",
  "audit.byConversation": "By conversation",
  "audit.byEngine": "By engine and model",
  "audit.byDay": "By day",
  "audit.inputTokens": "Input tokens",
  "audit.outputTokens": "Output tokens",
  "audit.previousMonth": "Previous month",
  "audit.nextMonth": "Next month",
  "audit.useModel": "Use model",
  "audit.checkEngines": "Check engines",
  "audit.botDefault": "Bot default",
  "audit.saving": "Saving…",
  "audit.unsaved": "Unsaved changes",
  "audit.noChanges": "No changes to save.",
  "audit.engineNextMessage": "The model changes on the next message. This conversation keeps its engine.",

  "notifications.loadError": "Could not update notifications.",
  "notifications.noLongerWaiting": "No longer waiting for an answer",

  "settings.group.You": "You",
  "settings.group.AI": "AI",
  "settings.group.Safety": "Safety",
  "settings.summary.general": "Appearance, language, updates and the setup guide.",
  "settings.summary.day": "Time zone, quiet hours, briefs and reminders.",
  "settings.summary.advanced": "Contact aliases and post drafts for your connected apps.",
  "settings.summary.phone": "A private link and a sign-in code for your phone.",
  "settings.summary.notifications": "Alerts when bots need you or work needs attention.",
  "settings.summary.profile": "Your display name and activity.",
  "settings.summary.engines": "Choose the AI your bots use.",
  "settings.summary.channels": "Optional Telegram alerts.",
  "settings.summary.approvals": "Saved command rules and previous decisions.",
  "settings.summary.account": "Devices, history export and permissions.",
  "header.engineModel": "Engine and model",

  "auth.codeHelp": "Enter the sign-in code you chose when setting up this app.",
  "approval.wants": "{name} wants to {action}",
  "approval.action.write": "write a file",
  "approval.action.edit": "edit a file",
  "approval.action.shell": "run a command",
  "approval.action.apps_run": "use a connected app",
  "approval.action.other": "use a tool",
  "files.title": "This bot’s files",
  "files.empty": "No files yet",
  "files.emptyHelp": "Files the bot writes appear here.",
  "phone.account": "This computer is signed in with {account}.",
  "phone.noPhone": "No phone has joined yet. On the phone, install Tailscale, sign in with {account}, and turn it on.",
  "phone.sameAccount": "the same account as this computer",
  "phone.counts": "Other devices joined: {joined}. Online: {online}.",
  "phone.cantOpen": "Can’t open the link?",
  "phone.connected": "The Tailscale app on your phone should show Connected.",
  "phone.same": "Use the same account on your phone and computer.",
  "phone.vpn": "On Android, check that the VPN key icon is on.",
  "phone.minute": "Try again after a minute.",
  "computer.only": "Do this from your computer",
  "computer.chat": "Back to chat",
  "phone.title": "Use on your phone",
  "phone.help": "Your website, privately on your own devices.",
  "phone.owner": "Open this page on the computer where you signed in as the owner.",
  "phone.checking": "Checking this computer…",
  "phone.devices": "Connect your devices",
  "phone.privateLink": "Turn on your private link",
  "phone.scan": "Scan to open your chats",
  "phone.install": "Install Tailscale",
  "phone.on": "Turn on",
  "phone.off": "Turn off",
  "phone.again": "Check again",
  "phone.check": "Checking…",
  "phone.newCode": "Make a new code",
  "phone.showCode": "Show sign-in code",
  "phone.codeHelp": "This code signs your phone in once and expires after five minutes. Keep it private. Your phone can chat and answer approvals.",
  "phone.readyCode": "Make a sign-in code when your phone is ready.",
  "phone.linkFirst": "Your sign-in code appears here after you turn on the link.",
  "phone.home": "Keep it on your home screen",
  "phone.iphone": "iPhone: in Safari, tap Share, then Add to Home Screen.",
  "phone.android": "Android: in Chrome, open the menu, then Add to Home screen or Install app.",
  "phone.keep": "Keep Tailscale connected. Chat and the microphone need a connection to your computer.",
  "phone.qr": "Scan to sign in on your phone",
  "phone.tailBefore": "Tailscale is a free private link between your own devices.",
  "phone.tailAfter": "on this computer and your phone, then sign in to the same account on both.",
  "phone.https": "Open Tailscale HTTPS settings",
  "bot.name": "Name",
  "bot.role": "Role",
  "bot.about": "About this bot",
  "bot.instructions": "Instructions",
  "bot.advanced": "Advanced",

  "rail.add": "Add",
  "rail.oneChat": "1 chat",
  "common.edit": "Edit",
  "header.allTools": "All chats and tools",
  "composer.chooseApp": "Choose an app",
  "composer.noApps": "No apps connected yet. Connect an app to use it here.",
  "composer.connectApp": "Connect an app",
  "composer.appAccess": "Choose which bots can use this account on the Apps page.",
  "settings.backChat": "Back to chat",
  "approval.field.path": "File",
  "approval.field.file_path": "File",
  "approval.field.content": "What it will write",
  "approval.field.command": "Command to run",
  "approval.field.old_string": "Text to replace",
  "approval.field.new_string": "Replacement text",
  "settings.nav.general": "General",
  "settings.nav.day": "Your day",
  "settings.nav.advanced": "Advanced",
  "settings.nav.phone": "Use on your phone",
  "settings.nav.profile": "Profile",
  "settings.nav.account": "Account & privacy",
  "settings.nav.engines": "Engines",
  "settings.nav.notifications": "Notifications",
  "settings.nav.channels": "Channels",
  "settings.nav.approvals": "Approvals",
  "settings.nav.apps": "Apps",

  "rail.yourBots": "Your bots",
  "rail.addBot": "Add bot",
  "rail.editBot": "Edit bot",
  "rail.deleteBot": "Delete bot",
  "rail.editNamed": "Edit {name}",
  "rail.deleteNamed": "Delete {name}",
  "rail.chats": "{n} chats",
  "messenger.navigation": "Open navigation",
  "messenger.tasks": "Tasks",
  "messenger.marketplace": "Marketplace",
  "messenger.chats": "Chats",
  "messenger.idle": "Idle",
  "messenger.waiting": "Waiting",
  "messenger.working": "Working",
  "messenger.jobs": "{count} jobs",
  "messenger.job": "1 job",
  "chat.blocked.failed": "This conversation cannot be opened.",
  "chat.blocked.loading": "Loading conversation…",
  "chat.blocked.broken": "Start a new session to continue this conversation.",
  "chat.blocked.noBot": "Set up a bot before sending a message.",
  "chat.blocked.waiting": "{name} is waiting for your answer above.",
  "chat.blocked.yourBot": "Your bot",
  "chat.blocked.running": "An answer is running…",
  "chat.blocked.engine": "This engine is unavailable. Check its settings.",
  "messenger.waitingCount": "Waiting for you · {count}",
  "messenger.owner": "Owner",
  "messenger.bot": "Bot",
  "rail.idle": "Idle",
  "rail.deleteTitle": "Delete {name} permanently?",
  "rail.keepBot": "Keep bot",
  "rail.deleting": "Deleting…",
  "rail.deletePermanently": "Delete permanently",
  "chat.goodMorning": "Good morning. What should {name} do?",
  "chat.goodAfternoon": "Good afternoon. What should {name} do?",
  "chat.goodEvening": "Good evening. What should {name} do?",
  "chat.starterReminder": "Remind me in an hour to...",
  "chat.starterPdf": "Read this PDF and sign it...",
  "chat.starterBot": "Ask {name} to look into...",
  "chat.starterReply": "Draft a reply to...",

  "theme.label": "Theme",
  "theme.system": "System",
  "theme.light": "Light",
  "theme.dark": "Dark",
  "common.close": "Close",
  "common.loading": "Loading…",
  "common.cancel": "Cancel",
  "common.delete": "Delete",
  "shell.newChat": "New chat",
  "shell.skip": "Skip to the conversation",
  "shell.openSidebar": "Open workspace tools",
  "shell.conversations": "Conversations",
  "sidebar.apps": "Apps",
  "sidebar.agents": "Bots",
  "sidebar.manageAgents": "Manage bots",
  "sidebar.newAgent": "New bot",
  "sidebar.noAgents": "A bot has its own instructions, notes and computer.",
  "sidebar.recent": "Recent",
  "sidebar.search": "Search conversations",
  "sidebar.loading": "Loading…",
  "sidebar.empty": "Start one with New chat; they are kept on this computer.",
  "sidebar.emptyArchived": "No conversations.",
  "sidebar.showArchived": "Show archived",
  "sidebar.hideArchived": "Hide archived",
  "sidebar.routines": "Routines",
  "sidebar.legacyTasks": "Older Boat tasks",
  "sidebar.settings": "Settings",
  "sidebar.rowActions": "Conversation actions",
  "sidebar.rename": "Rename",
  "sidebar.archive": "Archive",
  "sidebar.unarchive": "Unarchive",
  "sidebar.deleteAsk": "Delete…",
  "sidebar.deleteTitle": "Delete this conversation?",
  "sidebar.deleteBody": "Its messages and tool calls stored by this app are removed and cannot be restored. Claude's own copy of the session stays in your .claude folder.",
  "sidebar.renameLabel": "Conversation name",
  "sidebar.renameHint": "Enter to save, Escape to cancel",
  "sidebar.untitled": "New chat",
  "sidebar.archivedTag": "archived",
  "sidebar.showAll": "Show all conversations",
  "sidebar.showFewer": "Show fewer",
  "sidebar.showAllAgents": "Show all {n} bots",
  "sidebar.showFewerAgents": "Show fewer bots",
  "sidebar.agentActions": "Actions for {name}",
  "sidebar.agentSettings": "Bot settings",
  "sidebar.makeLead": "Make lead",
  "sidebar.removeLead": "Remove lead role",
  "sidebar.deleteAgent": "Delete bot…",
  "sidebar.noAgentsTitle": "No bots yet",
  "sidebar.emptyTitle": "No conversations yet",
  "sidebar.emptyAction": "Start a chat",
  "sidebar.loadingList": "Loading conversations",
  "time.now": "just now",
  "time.minutes": "{n} min ago",
  "time.hours": "{n} h ago",
  "time.today": "today",
  "time.yesterday": "yesterday",
  "time.days": "{n} days ago",
  "palette.title": "Go to",
  "palette.placeholder": "Search chats, bots and settings",
  "palette.empty": "Nothing matches.",
  "palette.newChat": "New chat",
  "palette.settings": "Settings",
  "palette.groupActions": "Actions",
  "palette.groupAgents": "Bots",
  "palette.groupChats": "Conversations",
  "palette.hint": "↑↓ to move, Enter to open, Esc to close",
  "status.working": "Working",
  "status.waiting": "Waiting for you",
  "status.unread": "Unread",
  "status.reset": "Needs a new session",
  "header.computer": "Computer",
  "chat.otherWaiting": "Waiting in other chats",
  "chat.untitledWaiting": "Chat",
  "chat.waitingCheckFailed": "Some chats could not be checked. Open their chat to retry.",
  "header.more": "More",
  "header.approvals": "Approvals",
  "header.files": "Files",
  "header.usage": "Usage",
  "header.agentForChat": "Bot for this chat",
  "header.noAgent": "No bot",
  "header.engine": "Choose engine and model",
  "header.reconnecting": "Reconnecting…",
  "header.unavailable": "Unavailable",
  "header.chatOnly": "chat only",
  "header.ready": "Ready",
  "notifications.title": "Notifications",
  "notifications.unread": "Notifications, {count} unread",
  "notifications.markAll": "Mark all read",
  "notifications.empty": "Nothing yet.",
  "chat.copy": "Copy message",
  "chat.copied": "Copied",
  "chat.working.thinking": "Thinking",
  "chat.working.tool": "Using {name}",
  "chat.working.waiting": "Waiting for you",
  "chat.loading": "Loading conversation",
  "chat.reaction.thumbsUp": "Thumbs up",
  "chat.reaction.thumbsDown": "Thumbs down",
  "chat.reaction.replyThumbsUp": "Reply: Looks good, proceed",
  "chat.reaction.replyThumbsDown": "Reply: No, please revise",
  "chat.reaction.sent": "Reaction sent",
  "chat.approval.show": "Show details",
  "chat.approval.hide": "Hide details",
  "composer.pasted": "Pasted text · {count} characters",
  "composer.removePasted": "Remove pasted text",
  "language.title": "App language",
  "language.description": "Choose a language. Your choice is saved in this browser and applies right away.",
  "language.label": "App language",
  "language.english": "English",
  "language.spanish": "Español",
  "channels.telegramTitle": "Telegram",
  "channels.telegramDescription": "Optional alerts and approval buttons. Chat happens in the website.",
  "channels.boatTasksTitle": "Boat tasks",
  "channels.boatTasksDescription": "Open the legacy task page for Boat task submissions and account setup.",
  "channels.boatTasksLink": "Open legacy Boat tasks",
  "channels.manageTelegram": "Manage Telegram in Settings → Channels",
  "channels.notConnected": "Not connected",
  "channels.connectedAs": "Connected as {userId}",
  "channels.linkTelegram": "Link Telegram",
  "channels.disconnect": "Disconnect",
  "channels.sendLinkCommand": "Telegram is for optional alerts. Open the website to chat.",
  "channels.copy": "Copy",
  "channels.copied": "Copied",
  "channels.copyFailed": "Could not copy. Select and copy the command instead.",
  "channels.waitingForLink": "Waiting for you to send it…",
  "channels.expiresAt": "Expires {time}",
  "channels.openTelegram": "Open Telegram →",
  "channels.generateCodeError": "Could not generate a code.",
  "channels.codeExpired": "Code expired — generate a new one.",
  "channels.boatTasksCompactDescription": "Manage Boat task submissions.",
  "channels.openBoatTasks": "Open Boat tasks",
  "chat.conversation": "Conversation",
  "chat.emptyPrompt": "Ask your bot something",
  "chat.emptyPromptWithAgent": "Ask {name} something",
  "chat.historyHint": "History stays on this computer. Attach images or text files with the paperclip, paste, or drop them on the message box.",
  "chat.jumpLatest": "Jump to latest",
  "chat.audioLink": "Audio or podcast link (25 MB, 20 minutes)",
  "chat.audioFormats": "WAV, MP3, M4A, OGG, FLAC or WebM. Attach a file or paste a direct public audio URL. Pages requiring sign-in or payment cannot be transcribed.",
  "chat.audioUnavailable": "Audio transcription is unavailable: configure the provider key, ffmpeg and ffprobe on the backend.",
  "chat.audioConsent": "I consent to send this audio to {provider} for transcription.",
  "chat.cancelAudio": "Cancel audio processing",
  "chat.transcriptCaveat": "Machine transcripts may contain uncertain words or names. Review the transcript before requesting later actions.",
  "composer.placeholder": "Message your bot",
  "composer.steerPlaceholder": "Type to steer the running turn",
  "composer.queuePlaceholder": "Type a message to send after this turn",
  "composer.steerHint": "Send this into the running turn",
  "composer.queueHint": "Queue this for the next turn",
  "composer.queuedForNext": "Queued for the next turn",
  "composer.removeQueued": "Remove queued message",
  "composer.retryQueued": "Retry sending queued message",
  "composer.queueFull": "The follow-up queue is full. Remove a message before adding another.",
  "composer.messageTooLong": "Messages can be at most 100,000 characters.",
  "composer.label": "Message",
  "composer.attach": "Attach files or media",
  "composer.attachButton": "Attach files",
  "composer.pickSkills": "Pick skills (/name)",
  "composer.pickSkillsButton": "Pick skills",
  "composer.stopping": "Stopping answer…",
  "composer.stopGenerating": "Stop generating",
  "composer.stoppingLabel": "Stopping answer",
  "composer.sending": "Sending…",
  "composer.sendMessage": "Send message",
  "composer.sendHint": "Send message (Enter)",
  "composer.enterMessageHint": "Enter a message to send",
  "composer.saveSkill": "Save as skill",
  "header.today": "Today",
  "header.todayHint": "Refresh today's brief",
  "sidebar.planner": "Tasks & calendar",
  "planner.title": "Tasks & calendar",
  "planner.description": "Plan your work, track deadlines, and see scheduled routines.",
  "planner.today": "Today",
  "sidebar.createAgent": "Create a bot",
  "sidebar.noConversations": "No conversations yet.",
  "search.placeholder": "Search conversations…",
  "search.label": "Search conversations",
  "search.includeArchived": "Include archived",
  "search.onlyAgent": "Only conversations with this bot",
  "search.anyAgent": "Any bot",
  "search.results": "Search results",
  "search.searching": "Searching…",
  "search.noResults": "No matching conversations.",
  "composer.pastedList": "Pasted text",
  "composer.skillsForMessage": "Skills for this message",
  "composer.removeSkill": "Remove skill {name}",
  "composer.skills": "Skills",
  "composer.noEnabledSkills": "No skills are switched on for this bot. Add one in the bot’s settings.",
  "composer.skillsLimit": "Up to {max} per message, used for the next message only.",
  "composer.dropAttach": "Drop to attach",
  "planner.runHistory": "Run & history",
  "planner.moveItem": "Move {title}",
  "planner.restore": "Restore",
  "planner.archive": "Archive",
  "planner.views": "Planner views",
  "planner.refresh": "Refresh",
  "planner.newTask": "New task",
  "planner.searchTasks": "Search tasks…",
  "planner.assignment": "Filter by assignment",
  "planner.allAssignments": "All assignments",
  "planner.unassigned": "Unassigned",
  "planner.priority": "Filter by priority",
  "planner.allPriorities": "All priorities",
  "planner.overdue": "Overdue",
  "planner.archived": "Archived",
  "planner.addToColumn": "Add task to {name}",
  "planner.noTasksHere": "No tasks here.",
  "planner.deadlinesFirst": "Deadlines first, followed by tasks without a due date. Completed tasks keep their workflow state.",
  "planner.noMatchingTasks": "No matching tasks",
  "planner.createOrAdjust": "Create a task or adjust your filters.",
  "planner.previousPeriod": "Previous period",
  "planner.nextPeriod": "Next period",
  "planner.routinesAndRuns": "Routines & runs",
  "planner.manageRoutines": "Manage routines",
  "planner.routineCalendar": "Routine calendar",
  "planner.deadlinesRoutinesLegend": "Task deadlines · ↻ Routines and run history",
  "planner.timesInTimezone": "All times are in {timezone}. Use + on a date to add a task.",
  "planner.addOnDate": "Add task on {date}",
  "planner.more": "{count} more",
  "planner.noDueDate": "Tasks without a due date ({count})",
  "header.todayDescription": "A fresh read of your local tasks, team work, routines and connected apps.",
  "common.refreshing": "Refreshing…",
  "common.refreshingToday": "Refreshing today’s brief…",
  "common.refresh": "Refresh",
  "common.starting": "Starting…",
  "chat.startNewSession": "Start a new session",
  "chat.directAudioUrl": "Direct podcast audio URL",
  "chat.transcriptNotice": "Machine transcripts may contain uncertain words or names. Review the transcript before requesting later actions.",
  "composer.skillsLimitReached": "You can choose up to {max} skills per message. Remove one to choose another.",
  "composer.noMatchingSkills": "No matching skills available. Try another name or open the skill picker.",
  "search.kindTitle": "Title",
  "search.kindYou": "You",
  "search.kindAgent": "Bot",
  "search.noResultsWithQuery": "No conversation mentions “{query}”.",
  "search.archivedHint": ". Archived conversations are not searched unless you include them.",
  "search.archived": "archived",
  "search.conversation": "Conversation {id}",
  "planner.viewBoard": "Board",
  "planner.viewMonth": "Month",
  "planner.viewWeek": "Week",
  "planner.viewUpcoming": "Upcoming",
  "planner.taskCount": "{count} tasks",
  "chat.refreshTodayError": "Could not refresh the Today brief. Try again.",
  "chat.audioConsentRequired": "Consent to send audio to {provider} before sending.",
  "auth.titleSetup": "Create your sign-in code",
  "auth.titleSignIn": "Sign in to Chief of Noumenon",
  "auth.signedInOpening": "Signed in. Opening…",
  "auth.working": "Working…",
  "auth.setupAndSignIn": "Create and sign in",
  "auth.signIn": "Sign in",
  "auth.loading": "Loading…",
  "auth.setupServerOnly": "No sign-in code has been set. Create it on the computer running this app with this command:",
  "auth.reloadAndSignIn": "Then reload this page and sign in.",
  "auth.setupHelp": "Choose a sign-in code of at least 10 characters. This is your password for this app; keep it safe for signing in on another browser.",
  "auth.passphrase": "Sign-in code",
  "auth.repeatPassphrase": "Repeat it",
  "auth.pairingPrompt": "Have a pairing code from Settings → Devices?",
  "auth.pairBrowser": "Pair this browser",
  "auth.passphrasesDiffer": "The sign-in codes do not match.",
  "auth.signInError": "Could not sign in. Try again.",
  "auth.workspaceError": "Could not open your workspace",
  "auth.tryAgain": "Try again",
  "auth.continueWithoutSetup": "Continue without the setup guide",
  "auth.stateError": "Could not read your sign-in or setup state.",
  "auth.hidePassphrase": "Hide sign-in code",
  "auth.showPassphrase": "Show sign-in code",
  "common.undo": "Undo",
  "common.operationError": "That did not work.",
  "approvals.allowedTab": "Always allowed",
  "approvals.decisionsTab": "Decisions",
  "approvals.healthTab": "Health",
  "approvals.title": "Approvals",
  "approvals.explanation": "A saved rule lets a shell command run without asking. Everything else still asks, and a command that affects basic safety (deleting your home folder, formatting a disk, a force push and similar) always asks, whatever the rule says. A rule that starts with certain words never matches a command that chains another one.",
  "approvals.onlyThisFolder": "Only rules that apply in this conversation’s folder",
  "approvals.loading": "Loading…",
  "approvals.empty": "No saved rules. Choose “Always allow this command” on a request, or add one below.",
  "approvals.emptyFolder": "No saved rules for this folder. Choose “Always allow this command” on a request, or add one below.",
  "approvals.addRule": "Add a rule",
  "approvals.exactly": "Exactly",
  "approvals.startsWith": "Starts with",
  "approvals.command": "Command",
  "approvals.folder": "Folder",
  "approvals.folderPlaceholder": "Folder (empty: every folder)",
  "approvals.remove": "Remove",
  "approvals.removeRule": "Remove the rule for {command}",
  "approvals.loadError": "Could not load the saved rules.",
  "approvals.saveError": "Could not save the rule.",
  "approvals.matchLabel": "How the command must match",
  "approval.waiting": "Waiting for you",
  "approval.allowed": "Allowed",
  "approval.denied": "Denied",
  "approval.expired": "Expired: nobody answered in time, so it did not run",
  "approval.cancelled": "Cancelled: the run ended before it was answered",
  "approval.computerRequest": "Let your bot use this computer's screen, keyboard and browser for this turn.",
  "approval.isolatedRequest": "Your bot wants to use an isolated machine, not this one.",
  "approval.toolRequest": "Your bot wants to use {tool}.",
  "approval.waitUntilAllowed": "It will not run until you allow it.",
  "approval.allowSaved": "Allowed by a saved rule, without asking",
  "approval.allowComputerRead": "Allowed without asking: reading inside the bot’s computer",
  "approval.acceptedEdits": "Allowed without asking: edits are accepted",
  "approval.planRefused": "Refused: plan only changes nothing",
  "approval.allowThisTurn": "Allow this turn",
  "approval.allow": "Allow",
  "approval.alwaysAllow": "Always allow this command",
  "approval.alwaysAllowHint": "Allow it now, and from now on run exactly this command in this folder without asking again.",
  "approval.deny": "Deny",
  "approval.allowedOnce": "Allowed this once only: {error}.",
  "approval.noLongerAlwaysAllowed": "No longer always allowed. Next time it asks again.",
  "approval.alwaysAllowedHere": "Always allowed in this folder from now on.",
  "approval.savedRuleAllows": "A saved rule allows this command.",
  "approval.stopAlwaysAllowing": "Stop always allowing",
  "team.title": "Team",
  "team.description": "A lead can create specialists and assign them work. Each bot keeps its own approvals.",
  "team.agentsTab": "Bots",
  "team.activityTab": "Activity",
  "team.coordination": "Let bots work together",
  "team.manage": "Manage",
  "team.noTeam": "No team yet",
  "team.noTeamHelp": "Choose a lead from your bots to start a team.",
  "team.addAgent": "Add a bot",
  "team.chooseLead": "Choose team lead",
  "team.selectAgent": "Select a bot…",
  "team.noJobs": "No delegated jobs yet",
  "team.noJobsHelp": "Jobs the lead hands to specialists show up here.",
  "team.activity": "Team activity",
  "team.makeLead": "Make lead",
  "team.removeMember": "Remove from team",
  "team.undoCreation": "Undo creation",
  "team.stopJob": "Stop this job",
  "team.stopError": "Could not stop this job.",
  "team.loadError": "Could not load the team.",
  "team.updateError": "Could not update the team.",
  "team.job": "Job {id}",
  "team.result": "Result",
  "team.openWork": "Open work",
  "team.instructionsReviewed": "Instructions written by bot {id} · reviewed",
  "team.instructionsReview": "Instructions written by bot {id} · review in Bots",
  "team.addedByYou": "Added by you",
  "team.canDelegate": "Can delegate",
  "team.workTab": "Work",
  "team.allWork": "All work",
  "team.needsAttention": "Needs attention",
  "team.runningWork": "Running",
  "team.waitingWork": "Waiting",
  "team.finishedWork": "Finished",
  "team.requestedBy": "Requested by",
  "team.assignedTo": "Assigned to",
  "team.elapsed": "Elapsed",
  "team.startedAt": "Started",
  "team.finishedAt": "Finished",
  "team.noMatchingJobs": "No matching jobs",
  "room.title": "Room",
  "room.new": "New room",
  "room.description": "Members share a conversation and answer one at a time. Their tools still require your approval.",
  "room.name": "Room name",
  "room.members": "Members",
  "room.memberLimit": "Elige hasta 12 agentes. Responden de uno en uno.",
  "room.removeHelp": "Removing a member skips their queued replies. Stop members who are working and wait for them to finish before removing them. If you add them back, they keep their work history and start with new room messages; old replies are never retried automatically.",
  "room.instructions": "Shared instructions",
  "room.instructionsHelp": "Visible to all members of the room. Do not put credentials here.",
  "room.responderQuestion": "Who answers without a tag?",
  "room.taggedOnly": "Only tagged members",
  "room.oneMember": "One member",
  "room.everyone": "Everyone",
  "room.defaultResponder": "Default responder",
  "room.chooseMember": "Choose a member…",
  "room.save": "Save room",
  "room.create": "Create room",
  "room.cancel": "Cancel",
  "room.loading": "Loading room…",
  "room.loadError": "Could not load this room.",
  "room.updateError": "Could not update the room.",
  "room.settings": "Room settings",
  "room.details": "Room details",
  "room.stop": "Stop room",
  "room.exportMarkdown": "Export Markdown",
  "room.exportJson": "Export JSON",
  "room.delete": "Delete room",
  "room.deleteConfirm": "Delete this room and its shared history?",
  "room.deletePermanently": "Delete room permanently",
  "room.keep": "Keep room",
  "room.held": "Held",
  "room.resume": "Resume",
  "room.hold": "Hold",
  "room.stopMember": "Stop",
  "room.seeWork": "See work",
  "room.startConversation": "Start the conversation.",
  "room.tagToReply": "Tag a member to ask them to reply.",
  "room.message": "Message the room",
  "room.writeMessage": "Write a message or tag a member…",
  "room.mention": "Mention a member",
  "room.send": "Send message",
  "room.sending": "Sending…",
  "room.retry": "Retry",
  "room.saveError": "Could not save this room.",
  "room.sendError": "Could not send. Your message is kept here.",
  "room.exportError": "Could not export the room.",
  "room.fullAccessRequired": "A device with full access can create and manage rooms.",
  "room.plural": "Rooms",
  "room.noRooms": "No rooms yet.",
  "room.working": "working",
  "room.queued": "Queued",
  "room.routeFollowUp": "Follow-up",
  "room.unread": "{count} unread messages",
  "room.saving": "Saving…",
  "onboarding.step.welcome": "Welcome",
  "onboarding.step.engine": "Connect an AI",
  "onboarding.step.agent": "Your first bot",
  "onboarding.step.ready": "Ready",
  "onboarding.error.readUnavailable": "Could not read setup progress.",
  "onboarding.error.saveConflict": "Setup changed in another window. Reload saved progress to continue.",
  "onboarding.error.saveFailed": "Could not save progress. Your edits remain here.",
  "onboarding.error.finishFailed": "Could not finish setup. Your saved changes are kept.",
  "onboarding.error.reopenFailed": "Could not reopen setup.",
  "onboarding.statusUnavailable": "Setup progress is unavailable.",
  "onboarding.retry": "Try again",
  "onboarding.loading": "Loading setup…",
  "onboarding.status.skipped": "Set up when you are ready",
  "onboarding.status.saved": "Your setup is saved",
  "onboarding.revisit": "You can revisit the guide. Existing bots, conversations and permissions stay as you left them.",
  "onboarding.continueSetup": "Continue setup",
  "onboarding.goToChat": "Go to chat",
  "onboarding.host.desktop": "Bots and their workspaces run on this computer.",
  "onboarding.host.server": "Bots and their workspaces run on the server hosting this app. Your browser does not grant access to this device's files.",
  "onboarding.saveStatus.saving": "Saving progress…",
  "onboarding.saveStatus.failed": "Progress could not be saved.",
  "onboarding.saveStatus.pending": "Changes waiting to save…",
  "onboarding.saveStatus.saved": "Progress saved. You can return later.",
  "onboarding.ariaLabel": "First-run setup",
  "onboarding.welcome.title": "Welcome to Chief of Noumenon",
  "onboarding.welcome.description": "Connect an AI, give your first bot a purpose, and try a request.",
  "onboarding.welcome.accountNote": "Your app account and your AI subscription are separate. Connect an AI you already use, or configure an API endpoint. Provider costs and limits still apply.",
  "onboarding.welcome.existingAgents": "You already have bots. Choose whether to keep using them in the bot step.",
  "onboarding.engine.title": "Connect an AI",
  "onboarding.engine.description": "Sign in with an existing subscription or add an API key. An engine must be ready before you continue.",
  "onboarding.agent.title": "Give your bot a purpose",
  "onboarding.agent.createStarter": "Create a starter bot",
  "onboarding.agent.name": "Bot name",
  "onboarding.agent.purpose": "What should it help with?",
  "onboarding.agent.firstRequest": "First request",
  "onboarding.agent.firstRequestHint": "This opens as a draft in chat. You review it and press Send.",
  "onboarding.agent.makeLead": "Make this bot the team lead so it can help create specialists and delegate work.",
  "onboarding.agent.askFirstNote": "Starts with Ask-first approvals. Choosing a role does not connect email, calendar or computer access.",
  "onboarding.agent.existing": "Continue with your existing bots or start a plain conversation. You can create a bot from Bots later.",
  "onboarding.ready.title": "Ready for your first conversation",
  "onboarding.model.default": "Default model",
  "onboarding.summary.createdAgent": "{name} will help with: {purpose}",
  "onboarding.summary.continueExisting": "Continue with your existing bots or a plain chat.",
  "onboarding.workspace.desktop": "New bots use this app's workspace on your computer.",
  "onboarding.workspace.server": "New bots use the configured server workspace.",
  "onboarding.approvalMode": "Bot approval mode starts at Ask first.",
  "onboarding.access.summary": "Optional apps and computer access",
  "onboarding.access.description": "Connect apps on the Apps page when you need them. Choose a computer in Bots when a task requires browser or desktop control.",
  "onboarding.access.native": "On a supported Mac, native computer access asks for system permissions. Denying those permissions does not prevent chat. Never grant screen access just to finish this guide.",
  "onboarding.openApps": "Open Apps",
  "onboarding.firstReplyFailed": "If the first reply fails, keep the bot and retry or choose another engine. Saving setup does not mean a reply has succeeded.",
  "onboarding.saveAgain": "Try saving again",
  "onboarding.reloadProgress": "Reload saved progress",
  "onboarding.back": "Back",
  "onboarding.continue": "Continue",
  "onboarding.saving": "Saving…",
  "onboarding.openChat": "Open chat",
  "onboarding.setUpLater": "Set up later",
  "onboarding.role.writing.name": "Writing partner",
  "onboarding.role.writing.purpose": "Help me draft and improve clear writing. Ask about the audience and intended outcome, preserve my meaning, and flag claims that need a source.",
  "onboarding.role.writing.firstRequest": "Help me improve a piece of writing. Ask what I am working on.",
  "onboarding.role.research.name": "Project researcher",
  "onboarding.role.research.purpose": "Help me research a project. Clarify the question, compare evidence, distinguish facts from assumptions, and cite sources when available.",
  "onboarding.role.research.firstRequest": "Help me research a project. Ask me about the question and constraints.",
  "onboarding.role.planning.name": "Planning assistant",
  "onboarding.role.planning.purpose": "Help me turn goals into realistic plans. Ask about deadlines and constraints, suggest concrete next actions, and leave changes to calendars or other apps for my approval.",
  "onboarding.role.planning.firstRequest": "Help me plan my next week. Ask me about my goals and commitments.",
} as const;

// Locale catalogs provide translated shared interface copy; any missing entry uses English.
export type MessageKey = Exclude<keyof typeof en,
  "settings.nav.cheat-sheet" | "settings.summary.cheat-sheet" | `messenger.${string}` | `chat.blocked.${string}` | `first.${string}` | "Cheat sheet" | "Shortcuts and habits for working with your bots." | `oneTap.${string}` | `roles.${string}` | `away.${string}` | `push.${string}` | `botSetup.${string}` | `jobs.${string}` | `folder.${string}` | `localBrowser.${string}` | `handedTab.${string}` | `teams.${string}` | `voiceChat.${string}` | `pages.${string}` | `scripts.${string}`
  | "voice.browserPrivacy" | "voice.browserFallback" | "voice.finishing" | keyof typeof phoneCompactMessages
  | "voice.recording" | "voice.language" | "voice.auto" | "voice.record" | "voice.stop" | "voice.opening" | "voice.transcribing"
  | "phone.account" | "phone.noPhone" | "phone.sameAccount" | "phone.counts"
  | "phone.cantOpen" | "phone.connected" | "phone.same" | "phone.vpn" | "phone.minute"
  | "computer.only" | "computer.chat"
  | "notifications.countOne"
  | "notifications.countMany"
  | "audit.name"
  | "audit.turns"
  | "audit.input"
  | "audit.output"
  | "audit.cost"
  | "audit.byConversation"
  | "audit.byEngine"
  | "audit.byDay"
  | "audit.inputTokens"
  | "audit.outputTokens"
  | "audit.previousMonth"
  | "audit.nextMonth"
  | "audit.useModel"
  | "audit.checkEngines"
  | "audit.botDefault"
  | "audit.saving"
  | "audit.unsaved"
  | "audit.noChanges"
  | "audit.engineNextMessage"

  | "notifications.loadError"
  | "notifications.noLongerWaiting"

  | "settings.group.You"
  | "settings.group.AI"
  | "settings.group.Safety"
  | "settings.summary.general"
  | "settings.summary.day"
  | "settings.summary.advanced"
  | "settings.summary.phone"
  | "settings.summary.notifications"
  | "settings.summary.profile"
  | "settings.summary.engines"
  | "settings.summary.channels"
  | "settings.summary.approvals"
  | "settings.summary.account"
  | "header.engineModel"

  | "auth.codeHelp"
  | "approval.wants"
  | "approval.action.write"
  | "approval.action.edit"
  | "approval.action.shell"
  | "approval.action.apps_run"
  | "approval.action.other"
  | "files.title"
  | "files.empty"
  | "files.emptyHelp"
  | "phone.title"
  | "phone.help"
  | "phone.owner"
  | "phone.checking"
  | "phone.devices"
  | "phone.privateLink"
  | "phone.scan"
  | "phone.install"
  | "phone.on"
  | "phone.off"
  | "phone.again"
  | "phone.check"
  | "phone.newCode"
  | "phone.showCode"
  | "phone.codeHelp"
  | "phone.readyCode"
  | "phone.linkFirst"
  | "phone.home"
  | "phone.iphone"
  | "phone.android"
  | "phone.keep"
  | "phone.qr"
  | "phone.tailBefore"
  | "phone.tailAfter"
  | "phone.https"
  | "bot.name"
  | "bot.role"
  | "bot.about"
  | "bot.instructions"
  | "bot.advanced"
  | "rail.add"
  | "rail.oneChat"
  | "common.edit"
  | "header.allTools"
  | "composer.chooseApp"
  | "composer.noApps"
  | "composer.connectApp"
  | "composer.appAccess"
  | "settings.backChat"
  | "approval.field.path"
  | "approval.field.file_path"
  | "approval.field.content"
  | "approval.field.command"
  | "approval.field.old_string"
  | "approval.field.new_string"
  | "settings.nav.general"
  | "settings.nav.day"
  | "settings.nav.advanced"
  | "settings.nav.phone"
  | "settings.nav.profile"
  | "settings.nav.account"
  | "settings.nav.engines"
  | "settings.nav.notifications"
  | "settings.nav.channels"
  | "settings.nav.approvals"
  | "settings.nav.apps"

  | "header.computer"
  | "chat.otherWaiting"
  | "chat.untitledWaiting"
  | "chat.waitingCheckFailed"
  | "rail.yourBots"
  | "rail.addBot"
  | "rail.editBot"
  | "rail.deleteBot"
  | "rail.editNamed"
  | "rail.deleteNamed"
  | "rail.chats"
  | "rail.idle"
  | "rail.deleteTitle"
  | "rail.keepBot"
  | "rail.deleting"
  | "rail.deletePermanently"
  | "chat.goodMorning"
  | "chat.goodAfternoon"
  | "chat.goodEvening"
  | "chat.starterReminder"
  | "chat.starterPdf"
  | "chat.starterBot"
  | "chat.starterReply"

  | "channels.telegramTitle"
  | "channels.telegramDescription"
  | "channels.boatTasksTitle"
  | "channels.boatTasksDescription"
  | "channels.boatTasksLink"
  | "channels.manageTelegram"
  | "channels.notConnected"
  | "channels.connectedAs"
  | "channels.linkTelegram"
  | "channels.disconnect"
  | "channels.sendLinkCommand"
  | "channels.copy"
  | "channels.copied"
  | "channels.copyFailed"
  | "channels.waitingForLink"
  | "channels.expiresAt"
  | "channels.openTelegram"
  | "channels.generateCodeError"
  | "channels.codeExpired"
  | "channels.boatTasksCompactDescription"
  | "channels.openBoatTasks"
  | "chat.reaction.thumbsUp"
  | "chat.reaction.thumbsDown"
  | "chat.reaction.replyThumbsUp"
  | "chat.reaction.replyThumbsDown"
  | "chat.reaction.sent"
  | "composer.steerPlaceholder"
  | "composer.queuePlaceholder"
  | "composer.steerHint"
  | "composer.queueHint"
  | "composer.queuedForNext"
  | "composer.removeQueued"
  | "composer.retryQueued"
  | "composer.queueFull"
  | "composer.messageTooLong"
>;
type EnglishKey = keyof typeof en;
export const LOCALES = ["en", "he", "de", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "ru", "tr", "zh"] as const;
export type Locale = (typeof LOCALES)[number];
export type LanguageChoice = Locale;

export const LANGUAGE_KEY = "od-language";
export const LANGUAGE_CHOICES: readonly LanguageChoice[] = LOCALES;
export const LANGUAGE_LABELS: Record<Locale, string> = {
  en: "English",
  he: "עברית",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  it: "Italiano",
  ja: "日本語",
  ko: "한국어",
  nl: "Nederlands",
  pl: "Polski",
  pt: "Português (Brasil)",
  ru: "Русский",
  tr: "Türkçe",
  zh: "简体中文",
};
export const LANGUAGE_TAGS: Record<Locale, string> = {
  en: "en",
  he: "he",
  de: "de",
  es: "es",
  fr: "fr",
  it: "it",
  ja: "ja",
  ko: "ko",
  nl: "nl",
  pl: "pl",
  pt: "pt-BR",
  ru: "ru",
  tr: "tr",
  zh: "zh-CN",
};

export const es: Partial<Record<EnglishKey, string>> = {
  "onboarding.step.welcome": "Bienvenida",
  "onboarding.step.engine": "Conectar una IA",
  "onboarding.step.agent": "Tu primer agente",
  "onboarding.step.ready": "Listo",
  "onboarding.error.readUnavailable": "No se pudo leer el progreso de configuración.",
  "onboarding.error.saveConflict": "La configuración cambió en otra ventana. Vuelve a cargar el progreso guardado para continuar.",
  "onboarding.error.saveFailed": "No se pudo guardar el progreso. Tus cambios siguen aquí.",
  "onboarding.error.finishFailed": "No se pudo completar la configuración. Se conservan los cambios guardados.",
  "onboarding.error.reopenFailed": "No se pudo volver a abrir la configuración.",
  "onboarding.statusUnavailable": "El progreso de configuración no está disponible.",
  "onboarding.retry": "Intentar de nuevo",
  "onboarding.loading": "Cargando configuración…",
  "onboarding.status.skipped": "Configúralo cuando quieras",
  "onboarding.status.saved": "Tu configuración está guardada",
  "onboarding.revisit": "Puedes volver a consultar la guía. Los agentes, conversaciones y permisos existentes se mantienen tal como los dejaste.",
  "onboarding.continueSetup": "Continuar con la configuración",
  "onboarding.goToChat": "Ir al chat",
  "onboarding.host.desktop": "Los agentes y sus espacios de trabajo se ejecutan en este ordenador.",
  "onboarding.host.server": "Los agentes y sus espacios de trabajo se ejecutan en el servidor que aloja esta aplicación. Tu navegador no da acceso a los archivos de este dispositivo.",
  "onboarding.saveStatus.saving": "Guardando progreso…",
  "onboarding.saveStatus.failed": "No se pudo guardar el progreso.",
  "onboarding.saveStatus.pending": "Cambios pendientes de guardar…",
  "onboarding.saveStatus.saved": "Progreso guardado. Puedes volver más tarde.",
  "onboarding.ariaLabel": "Configuración inicial",
  "onboarding.welcome.title": "Te damos la bienvenida a Chief of Noumenon",
  "onboarding.welcome.description": "Conecta una IA, asigna un propósito a tu primer agente y prueba una solicitud.",
  "onboarding.welcome.accountNote": "Tu cuenta de la aplicación y tu suscripción de IA son independientes. Conecta una IA que ya uses o configura un endpoint de API. Siguen aplicándose los costes y límites del proveedor.",
  "onboarding.welcome.existingAgents": "Ya tienes agentes. En el paso de agentes, elige si quieres seguir usándolos.",
  "onboarding.engine.title": "Conectar una IA",
  "onboarding.engine.description": "Inicia sesión con una suscripción que ya tengas o añade una clave de API. Debe haber un motor listo antes de continuar.",
  "onboarding.agent.title": "Asigna un propósito a tu agente",
  "onboarding.agent.createStarter": "Crear un agente inicial",
  "onboarding.agent.name": "Nombre del agente",
  "onboarding.agent.purpose": "¿En qué debería ayudarte?",
  "onboarding.agent.firstRequest": "Primera solicitud",
  "onboarding.agent.firstRequestHint": "Se abrirá como borrador en el chat. Revísalo y pulsa Enviar.",
  "onboarding.agent.makeLead": "Haz que este agente sea el líder del equipo para que ayude a crear especialistas y delegar trabajo.",
  "onboarding.agent.askFirstNote": "Empieza con aprobaciones de tipo Preguntar primero. Elegir un rol no conecta el correo electrónico, el calendario ni el ordenador.",
  "onboarding.agent.existing": "Continúa con tus agentes actuales o inicia una conversación sencilla. Más adelante puedes crear un agente desde Agentes.",
  "onboarding.ready.title": "Todo listo para tu primera conversación",
  "onboarding.model.default": "Modelo predeterminado",
  "onboarding.summary.createdAgent": "{name} te ayudará con: {purpose}",
  "onboarding.summary.continueExisting": "Continúa con tus agentes actuales o con un chat sencillo.",
  "onboarding.workspace.desktop": "Los agentes nuevos usan el espacio de trabajo de esta aplicación en tu ordenador.",
  "onboarding.workspace.server": "Los agentes nuevos usan el espacio de trabajo configurado en el servidor.",
  "onboarding.approvalMode": "El modo de aprobación del agente empieza en Preguntar primero.",
  "onboarding.access.summary": "Acceso opcional a aplicaciones y al ordenador",
  "onboarding.access.description": "Conecta aplicaciones desde la página Aplicaciones cuando las necesites. En Agentes, elige un ordenador si una tarea requiere controlar el navegador o el escritorio.",
  "onboarding.access.native": "En un Mac compatible, el acceso nativo al ordenador solicita permisos del sistema. Denegarlos no impide usar el chat. Nunca concedas acceso a la pantalla solo para completar esta guía.",
  "onboarding.openApps": "Abrir Aplicaciones",
  "onboarding.firstReplyFailed": "Si falla la primera respuesta, conserva el agente e inténtalo de nuevo o elige otro motor. Guardar la configuración no significa que se haya generado una respuesta correctamente.",
  "onboarding.saveAgain": "Intentar guardar de nuevo",
  "onboarding.reloadProgress": "Volver a cargar el progreso guardado",
  "onboarding.back": "Atrás",
  "onboarding.continue": "Continuar",
  "onboarding.saving": "Guardando…",
  "onboarding.openChat": "Abrir chat",
  "onboarding.setUpLater": "Configurar más tarde",
  "onboarding.role.writing.name": "Colaborador de escritura",
  "onboarding.role.writing.purpose": "Ayúdame a redactar y mejorar textos claros. Pregunta por la audiencia y el objetivo, conserva mi intención y señala las afirmaciones que necesitan una fuente.",
  "onboarding.role.writing.firstRequest": "Ayúdame a mejorar un texto. Pregúntame en qué estoy trabajando.",
  "onboarding.role.research.name": "Investigador de proyectos",
  "onboarding.role.research.purpose": "Ayúdame a investigar un proyecto. Aclara la pregunta, compara las pruebas, distingue los hechos de las suposiciones y cita las fuentes cuando estén disponibles.",
  "onboarding.role.research.firstRequest": "Ayúdame a investigar un proyecto. Pregúntame por la pregunta y las limitaciones.",
  "onboarding.role.planning.name": "Asistente de planificación",
  "onboarding.role.planning.purpose": "Ayúdame a convertir objetivos en planes realistas. Pregunta por los plazos y las limitaciones, sugiere próximos pasos concretos y deja cualquier cambio en calendarios u otras aplicaciones pendiente de mi aprobación.",
  "onboarding.role.planning.firstRequest": "Ayúdame a planificar la próxima semana. Pregúntame por mis objetivos y compromisos.",
  "theme.label": "Tema",
  "theme.system": "Sistema",
  "theme.light": "Claro",
  "theme.dark": "Oscuro",
  "common.close": "Cerrar",
  "common.loading": "Cargando…",
  "common.cancel": "Cancelar",
  "common.delete": "Eliminar",
  "shell.newChat": "Nuevo chat",
  "shell.skip": "Saltar a la conversación",
  "shell.openSidebar": "Abrir conversaciones",
  "shell.conversations": "Conversaciones",
  "sidebar.apps": "Aplicaciones",
  "sidebar.agents": "Agentes",
  "sidebar.manageAgents": "Administrar agentes",
  "sidebar.newAgent": "Nuevo agente",
  "sidebar.noAgents": "Cada agente tiene sus propias instrucciones, notas y equipo.",
  "sidebar.recent": "Recientes",
  "sidebar.search": "Buscar conversaciones",
  "sidebar.loading": "Cargando…",
  "sidebar.empty": "Empieza con Nuevo chat; las conversaciones se guardan en este equipo.",
  "sidebar.emptyArchived": "No hay conversaciones.",
  "sidebar.showArchived": "Mostrar archivadas",
  "sidebar.hideArchived": "Ocultar archivadas",
  "sidebar.routines": "Rutinas",
  "sidebar.legacyTasks": "Tareas anteriores de Boat",
  "sidebar.settings": "Configuración",
  "sidebar.rowActions": "Acciones de la conversación",
  "sidebar.rename": "Cambiar nombre",
  "sidebar.archive": "Archivar",
  "sidebar.unarchive": "Desarchivar",
  "sidebar.deleteAsk": "Eliminar…",
  "sidebar.deleteTitle": "¿Eliminar esta conversación?",
  "sidebar.deleteBody": "Se eliminarán de forma permanente sus mensajes y las llamadas a herramientas guardadas por esta aplicación. La copia de la sesión de Claude seguirá en tu carpeta .claude.",
  "sidebar.renameLabel": "Nombre de la conversación",
  "sidebar.renameHint": "Pulsa Intro para guardar o Esc para cancelar",
  "sidebar.untitled": "Nuevo chat",
  "sidebar.archivedTag": "archivada",
  "sidebar.showAll": "Mostrar todas las conversaciones",
  "sidebar.showFewer": "Mostrar menos",
  "sidebar.showAllAgents": "Mostrar los {n} agentes",
  "sidebar.showFewerAgents": "Mostrar menos agentes",
  "sidebar.agentActions": "Acciones de {name}",
  "sidebar.agentSettings": "Configuración del agente",
  "sidebar.makeLead": "Asignar como líder",
  "sidebar.removeLead": "Quitar el rol de líder",
  "sidebar.deleteAgent": "Eliminar agente…",
  "sidebar.noAgentsTitle": "Todavía no hay agentes",
  "sidebar.emptyTitle": "Todavía no hay conversaciones",
  "sidebar.emptyAction": "Iniciar un chat",
  "sidebar.loadingList": "Cargando conversaciones",
  "time.now": "ahora",
  "time.minutes": "hace {n} min",
  "time.hours": "hace {n} h",
  "time.today": "hoy",
  "time.yesterday": "ayer",
  "time.days": "hace {n} días",
  "palette.title": "Ir a",
  "palette.placeholder": "Buscar chats, agentes y configuración",
  "palette.empty": "No hay resultados.",
  "palette.newChat": "Nuevo chat",
  "palette.settings": "Configuración",
  "palette.groupActions": "Acciones",
  "palette.groupAgents": "Agentes",
  "palette.groupChats": "Conversaciones",
  "palette.hint": "↑↓ para moverte, Intro para abrir y Esc para cerrar",
  "status.working": "Trabajando",
  "status.waiting": "Esperando tu respuesta",
  "status.unread": "Sin leer",
  "status.reset": "Necesita una sesión nueva",
  "header.more": "Más",
  "header.approvals": "Aprobaciones",
  "header.files": "Archivos",
  "header.usage": "Uso",
  "header.agentForChat": "Agente de este chat",
  "header.noAgent": "Ningún agente",
  "header.engine": "Elegir motor y modelo",
  "header.reconnecting": "Reconectando…",
  "header.unavailable": "No disponible",
  "header.chatOnly": "solo chat",
  "header.ready": "Listo",
  "notifications.title": "Notificaciones",
  "notifications.unread": "Notificaciones, {count} sin leer",
  "notifications.markAll": "Marcar todo como leído",
  "notifications.empty": "Todavía no hay notificaciones.",
  "chat.copy": "Copiar mensaje",
  "chat.copied": "Copiado",
  "chat.working.thinking": "Pensando",
  "chat.working.tool": "Usando {name}",
  "chat.working.waiting": "Esperando tu respuesta",
  "chat.loading": "Cargando conversación",
  "chat.reaction.thumbsUp": "Me gusta",
  "chat.reaction.thumbsDown": "No me gusta",
  "chat.reaction.replyThumbsUp": "Responder: Adelante",
  "chat.reaction.replyThumbsDown": "Responder: Por favor, revisa",
  "chat.reaction.sent": "Reacción enviada",
  "chat.approval.show": "Mostrar detalles",
  "chat.approval.hide": "Ocultar detalles",
  "composer.pasted": "Texto pegado · {count} caracteres",
  "composer.removePasted": "Quitar el texto pegado",
  "language.title": "Idioma de la aplicación",
  "language.description": "Elige un idioma. Tu elección se guarda en este navegador y se aplica de inmediato.",
  "language.label": "Idioma de la aplicación",
  "language.english": "English",
  "language.spanish": "Español",
  "chat.conversation": "Conversación",
  "chat.emptyPrompt": "Pregúntale algo a tu agente",
  "chat.emptyPromptWithAgent": "Pregúntale algo a {name}",
  "chat.historyHint": "El historial permanece en este equipo. Adjunta imágenes o archivos de texto con el clip, pégalos o arrástralos al cuadro de mensaje.",
  "chat.jumpLatest": "Ir al mensaje más reciente",
  "chat.audioLink": "Enlace de audio o pódcast (25 MB, 20 minutos)",
  "chat.audioFormats": "WAV, MP3, M4A, OGG, FLAC o WebM. Adjunta un archivo o pega una URL pública directa de audio. No se pueden transcribir páginas que requieran iniciar sesión o pagar.",
  "chat.audioUnavailable": "La transcripción de audio no está disponible: configura la clave del proveedor, ffmpeg y ffprobe en el servidor.",
  "chat.audioConsent": "Acepto enviar este audio a {provider} para su transcripción.",
  "chat.cancelAudio": "Cancelar el procesamiento de audio",
  "chat.transcriptCaveat": "Las transcripciones automáticas pueden contener palabras o nombres dudosos. Revisa la transcripción antes de pedir otras acciones.",
  "composer.placeholder": "Escribe a tu agente",
  "composer.label": "Mensaje",
  "composer.attach": "Adjuntar archivos o contenido multimedia",
  "composer.attachButton": "Adjuntar archivos",
  "composer.pickSkills": "Elegir habilidades (/name)",
  "composer.pickSkillsButton": "Elegir habilidades",
  "composer.stopping": "Deteniendo la respuesta…",
  "composer.stopGenerating": "Detener generación",
  "composer.stoppingLabel": "Deteniendo la respuesta",
  "composer.sending": "Enviando…",
  "composer.sendMessage": "Enviar mensaje",
  "composer.sendHint": "Enviar mensaje (Enter)",
  "composer.enterMessageHint": "Escribe un mensaje para enviar",
  "composer.saveSkill": "Guardar como habilidad",
  "header.today": "Hoy",
  "header.todayHint": "Actualizar el resumen de hoy",
  "sidebar.planner": "Tareas y calendario",
  "planner.title": "Tareas y calendario",
  "planner.description": "Planifica tu trabajo, sigue los plazos y consulta las rutinas programadas.",
  "planner.today": "Hoy",
  "sidebar.createAgent": "Crear un agente",
  "sidebar.noConversations": "Aún no hay conversaciones.",
  "search.placeholder": "Buscar conversaciones…",
  "search.label": "Buscar conversaciones",
  "search.includeArchived": "Incluir archivadas",
  "search.onlyAgent": "Solo conversaciones con este agente",
  "search.anyAgent": "Cualquier agente",
  "search.results": "Resultados de búsqueda",
  "search.searching": "Buscando…",
  "search.noResults": "No hay conversaciones coincidentes.",
  "composer.pastedList": "Texto pegado",
  "composer.skillsForMessage": "Habilidades para este mensaje",
  "composer.removeSkill": "Quitar la habilidad {name}",
  "composer.skills": "Habilidades",
  "composer.noEnabledSkills": "No hay habilidades activadas para este agente. Añade una en sus ajustes.",
  "composer.skillsLimit": "Hasta {max} por mensaje, solo para el siguiente mensaje.",
  "composer.dropAttach": "Suelta aquí para adjuntar",
  "planner.runHistory": "Ejecuciones & historial",
  "planner.moveItem": "Mover {title}",
  "planner.restore": "Restaurar",
  "planner.archive": "Archivar",
  "planner.views": "Vistas del planificador",
  "planner.refresh": "Actualizar",
  "planner.newTask": "Nueva tarea",
  "planner.searchTasks": "Buscar tareas…",
  "planner.assignment": "Filtrar por asignación",
  "planner.allAssignments": "Todas las asignaciones",
  "planner.unassigned": "Sin asignar",
  "planner.priority": "Filtrar por prioridad",
  "planner.allPriorities": "Todas las prioridades",
  "planner.overdue": "Atrasadas",
  "planner.archived": "Archivadas",
  "planner.addToColumn": "Añadir una tarea a {name}",
  "planner.noTasksHere": "No hay tareas aquí.",
  "planner.deadlinesFirst": "Primero, las fechas límite; después, las tareas sin fecha de vencimiento. Las tareas completadas mantienen su estado en el flujo de trabajo.",
  "planner.noMatchingTasks": "No hay tareas coincidentes",
  "planner.createOrAdjust": "Crea una tarea o ajusta los filtros.",
  "planner.previousPeriod": "Periodo anterior",
  "planner.nextPeriod": "Periodo siguiente",
  "planner.routinesAndRuns": "Rutinas & ejecuciones",
  "planner.manageRoutines": "Administrar rutinas",
  "planner.routineCalendar": "Calendario de rutinas",
  "planner.deadlinesRoutinesLegend": "Fechas límite de tareas · ↻ Rutinas e historial de ejecuciones",
  "planner.timesInTimezone": "Todas las horas están en {timezone}. Usa + en una fecha para añadir una tarea.",
  "planner.addOnDate": "Añadir una tarea el {date}",
  "planner.more": "{count} más",
  "planner.noDueDate": "Tareas sin fecha de vencimiento ({count})",
  "header.todayDescription": "Una actualización de tus tareas locales, el trabajo del equipo, las rutinas y las aplicaciones conectadas.",
  "common.refreshing": "Actualizando…",
  "common.refreshingToday": "Actualizando el resumen de hoy…",
  "common.refresh": "Actualizar",
  "common.starting": "Iniciando…",
  "chat.startNewSession": "Iniciar una sesión nueva",
  "chat.directAudioUrl": "URL directa del audio del pódcast",
  "chat.transcriptNotice": "Las transcripciones automáticas pueden contener palabras o nombres dudosos. Revísala antes de solicitar acciones posteriores.",
  "composer.skillsLimitReached": "Puedes elegir hasta {max} habilidades por mensaje. Quita una para elegir otra.",
  "composer.noMatchingSkills": "No hay habilidades coincidentes. Prueba con otro nombre o abre el selector de habilidades.",
  "search.kindTitle": "Título",
  "search.kindYou": "Tú",
  "search.kindAgent": "Agente",
  "search.noResultsWithQuery": "Ninguna conversación menciona “{query}”.",
  "search.archivedHint": ". Las conversaciones archivadas no se buscan a menos que las incluyas.",
  "search.archived": "archivada",
  "search.conversation": "Conversación {id}",
  "planner.viewBoard": "Tablero",
  "planner.viewMonth": "Mes",
  "planner.viewWeek": "Semana",
  "planner.viewUpcoming": "Próximas",
  "planner.taskCount": "{count} tareas",
  "chat.refreshTodayError": "No se pudo actualizar el resumen de hoy. Inténtalo de nuevo.",
  "chat.audioConsentRequired": "Da tu consentimiento para enviar audio a {provider} antes de enviarlo.",
  "auth.titleSetup": "Establecer la frase de contraseña del propietario",
  "auth.titleSignIn": "Iniciar sesión en Chief of Noumenon",
  "auth.signedInOpening": "Sesión iniciada. Abriendo…",
  "auth.working": "Procesando…",
  "auth.setupAndSignIn": "Establecer frase de contraseña e iniciar sesión",
  "auth.signIn": "Iniciar sesión",
  "auth.loading": "Cargando…",
  "auth.setupServerOnly": "Aún no se ha establecido ninguna frase de contraseña del propietario y solo se puede configurar desde el propio servidor. En el servidor, ejecuta:",
  "auth.reloadAndSignIn": "A continuación, vuelve a cargar esta página e inicia sesión.",
  "auth.setupHelp": "Esta frase de contraseña protege este servidor. Usa al menos 10 caracteres; tendrás que iniciar sesión con ella en cada navegador nuevo.",
  "auth.passphrase": "Frase de contraseña",
  "auth.repeatPassphrase": "Repítela",
  "auth.pairingPrompt": "¿Tienes un código de emparejamiento de Ajustes → Dispositivos?",
  "auth.pairBrowser": "Emparejar este navegador",
  "auth.passphrasesDiffer": "Las frases de contraseña no coinciden.",
  "auth.signInError": "No se pudo iniciar sesión. Inténtalo de nuevo.",
  "auth.workspaceError": "No se pudo abrir tu espacio de trabajo",
  "auth.tryAgain": "Intentar de nuevo",
  "auth.continueWithoutSetup": "Continuar sin la guía de configuración",
  "auth.stateError": "No se pudo leer el estado de inicio de sesión o configuración.",
  "auth.hidePassphrase": "Ocultar frase de contraseña",
  "auth.showPassphrase": "Mostrar frase de contraseña",
  "approvals.allowedTab": "Permitidos",
  "approvals.decisionsTab": "Decisiones",
  "approvals.healthTab": "Estado",
  "approvals.title": "Reglas de aprobación",
  "approvals.explanation": "Controla qué comandos pueden ejecutarse sin pedir aprobación.",
  "approvals.onlyThisFolder": "Solo esta carpeta",
  "approvals.loading": "Cargando reglas…",
  "approvals.empty": "Aún no hay reglas.",
  "approvals.emptyFolder": "No hay reglas para esta carpeta.",
  "approvals.addRule": "Añadir regla",
  "approvals.exactly": "Coincide exactamente",
  "approvals.startsWith": "Empieza por",
  "approvals.command": "Comando",
  "approvals.folder": "Carpeta",
  "approvals.folderPlaceholder": "Selecciona una carpeta",
  "approvals.remove": "Quitar",
  "approvals.removeRule": "Quitar la regla para {command}",
  "approvals.loadError": "No se pudieron cargar las reglas.",
  "approvals.saveError": "No se pudo guardar la regla.",
  "approval.waiting": "Esperando aprobación",
  "approval.allowed": "Aprobado",
  "approval.denied": "Rechazado",
  "approval.expired": "Caducado",
  "approval.cancelled": "Cancelado",
  "approval.computerRequest": "Solicitud de acceso al ordenador",
  "approval.isolatedRequest": "Solicitud de entorno aislado",
  "approval.toolRequest": "Tu agente quiere usar {tool}.",
  "approval.waitUntilAllowed": "Espera a que se apruebe esta solicitud.",
  "approval.allowSaved": "Permitir y recordar",
  "approval.allowComputerRead": "Permitir lectura del ordenador",
  "approval.acceptedEdits": "Aceptar cambios",
  "approval.planRefused": "El agente rechazó el plan.",
  "approval.allowThisTurn": "Permitir esta vez",
  "approval.allow": "Permitir",
  "approval.alwaysAllow": "Permitir siempre",
  "approval.deny": "Rechazar",
  "team.title": "Equipo",
  "team.description": "Coordina agentes y revisa el trabajo del equipo.",
  "team.agentsTab": "Agentes",
  "team.activityTab": "Actividad",
  "team.coordination": "Coordinación",
  "team.manage": "Administrar equipo",
  "team.noTeam": "Aún no hay equipo",
  "team.noTeamHelp": "Añade agentes para formar un equipo.",
  "team.addAgent": "Añadir agente",
  "team.chooseLead": "Elegir líder",
  "team.selectAgent": "Seleccionar agente",
  "team.noJobs": "Aún no hay tareas",
  "team.noJobsHelp": "Las tareas del equipo aparecerán aquí.",
  "team.activity": "Actividad del equipo",
  "team.makeLead": "Convertir en líder",
  "team.removeMember": "Quitar del equipo",
  "team.undoCreation": "Deshacer creación",
  "team.stopJob": "Detener tarea",
  "room.title": "Salas",
  "room.new": "Nueva sala",
  "room.description": "Los miembros comparten una conversación y responden de uno en uno. El uso de sus herramientas sigue requiriendo tu aprobación.",
  "room.name": "Nombre de la sala",
  "room.members": "Miembros",
  "room.memberLimit": "Límite de miembros alcanzado.",
  "room.removeHelp": "Quitar a un miembro de esta sala.",
  "room.instructions": "Instrucciones",
  "room.instructionsHelp": "Indica a los agentes cómo trabajar en esta sala.",
  "room.responderQuestion": "¿Quién debe responder?",
  "room.taggedOnly": "Solo el agente mencionado",
  "room.oneMember": "Un miembro",
  "room.everyone": "Todos",
  "room.defaultResponder": "Agente predeterminado",
  "room.chooseMember": "Elegir miembro",
  "room.save": "Guardar",
  "room.create": "Crear sala",
  "room.cancel": "Cancelar",
  "room.loading": "Cargando salas…",
  "room.loadError": "No se pudo cargar esta sala.",
  "room.updateError": "No se pudo actualizar esta sala.",
  "room.settings": "Configuración de la sala",
  "room.details": "Detalles de la sala",
  "room.stop": "Detener",
  "room.exportMarkdown": "Exportar Markdown",
  "room.exportJson": "Exportar JSON",
  "room.delete": "Eliminar sala",
  "room.deleteConfirm": "¿Quieres eliminar esta sala?",
  "room.deletePermanently": "Eliminar sala permanentemente",
  "room.keep": "Conservar sala",
  "room.held": "En pausa",
  "room.resume": "Reanudar",
  "room.hold": "Pausar",
  "room.stopMember": "Detener miembro",
  "room.seeWork": "Ver trabajo",
  "room.startConversation": "Iniciar conversación",
  "room.tagToReply": "Menciona a un agente para que responda.",
  "room.message": "Mensaje",
  "room.writeMessage": "Escribe un mensaje…",
  "room.mention": "Mencionar a un miembro",
  "room.send": "Enviar",
  "room.sending": "Enviando…",
  "room.retry": "Reintentar",
  "approvals.matchLabel": "Cómo debe coincidir el comando",
  "approval.alwaysAllowHint": "Permítelo ahora y, a partir de ahora, ejecuta exactamente este comando en esta carpeta sin volver a preguntar.",
  "approval.allowedOnce": "Permitido solo esta vez: {error}.",
  "approval.noLongerAlwaysAllowed": "Ya no está siempre permitido. La próxima vez volverá a pedir aprobación.",
  "approval.alwaysAllowedHere": "Siempre permitido en esta carpeta a partir de ahora.",
  "approval.savedRuleAllows": "Una regla guardada permite este comando.",
  "approval.stopAlwaysAllowing": "Dejar de permitir siempre",
  "common.undo": "Deshacer",
  "common.operationError": "No se pudo completar.",
  "room.saveError": "No se pudo guardar esta sala.",
  "room.sendError": "No se pudo enviar el mensaje en esta sala.",
  "room.exportError": "No se pudo exportar esta sala.",
  "room.fullAccessRequired": "Un dispositivo con acceso completo puede crear y administrar salas.",
  "room.plural": "Salas",
  "room.noRooms": "Aún no hay salas.",
  "room.working": "trabajando",
  "room.queued": "En cola",
  "room.routeFollowUp": "Seguimiento",
  "room.unread": "{count} mensajes sin leer",
  "room.saving": "Guardando…",
  "team.stopError": "No se pudo detener esta tarea.",
  "team.loadError": "No se pudo cargar el equipo.",
  "team.updateError": "No se pudo actualizar el equipo.",
  "team.job": "Tarea {id}",
  "team.result": "Resultado",
  "team.openWork": "Abrir trabajo",
  "team.instructionsReviewed": "Instrucciones escritas por el agente {id} · revisadas",
  "team.instructionsReview": "Instrucciones escritas por el agente {id} · revisar en Agentes",
  "team.addedByYou": "Añadido por ti",
  "team.canDelegate": "Puede delegar",
};

const catalogs: Record<Locale, Partial<Record<MessageKey, string>>> = {
  en,
  he,
  de,
  es,
  fr,
  it,
  ja,
  ko,
  nl,
  pl,
  pt,
  ru,
  tr,
  zh,
};

type SupplementalCatalog = Record<Locale, Record<string, string>>;
const supplementalCatalogs = [agentTeamMessages, knowledgeRoutinesMessages, appSettingsMessages, chatAppsMessages] as unknown as SupplementalCatalog[];
const writableCatalogs = catalogs as unknown as Record<Locale, Record<string, string>>;
for (const locale of LOCALES) {
  for (const supplemental of supplementalCatalogs) {
    Object.assign(writableCatalogs[locale], supplemental[locale]);
  }
}

Object.assign(writableCatalogs.en, upstreamEnglish);
Object.assign(writableCatalogs.he, firstHebrew);
Object.assign(writableCatalogs.he, auditHebrew);
Object.assign(writableCatalogs.he, handedTabHebrew);
Object.assign(writableCatalogs.he, teamsHebrew);
Object.assign(writableCatalogs.he, voiceChatHebrew);
Object.assign(writableCatalogs.he, pagesHebrew);
Object.assign(writableCatalogs.he, scriptRoutinesHebrew);
Object.assign(writableCatalogs.he, phoneCompactHebrew);
// Shown inside the phone's "More tools" sheet, where an English row among Hebrew ones stands out.
Object.assign(writableCatalogs.he, { "chat.audioLink": "קישור לשמע או לפודקאסט (25 MB, 20 דקות)" });

function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function parseLanguageChoice(value: unknown): LanguageChoice {
  // Older versions stored "system". Keep those browsers on the documented English default.
  return typeof value === "string" && isLocale(value) ? value : "en";
}

export function resolveLocale(choice: LanguageChoice, _systemLocale = "en"): Locale {
  return choice;
}

export function readLanguage(storage: () => StorageLike): LanguageChoice {
  try {
    return parseLanguageChoice(storage().getItem(LANGUAGE_KEY));
  } catch {
    return "en";
  }
}

export function writeLanguage(storage: () => StorageLike, choice: LanguageChoice): boolean {
  try {
    storage().setItem(LANGUAGE_KEY, choice);
    return true;
  } catch {
    return false;
  }
}

type DocumentLike = {
  documentElement: {
    lang: string;
    dir?: string;
    dataset: Record<string, string | undefined>;
  };
};

export function applyLanguage(doc: DocumentLike, choice: LanguageChoice, _systemLocale = "en"): Locale {
  doc.documentElement.lang = LANGUAGE_TAGS[choice];
  doc.documentElement.dir = choice === "he" ? "rtl" : "ltr";
  doc.documentElement.dataset.languageChoice = choice;
  return choice;
}

export const LANGUAGE_INIT_SCRIPT =
  '(function(){var d=document.documentElement,c="en",a=' +
  JSON.stringify(LOCALES) +
  ';function ok(v){return a.indexOf(v)>=0}' +
  'try{var v=localStorage.getItem(' + JSON.stringify(LANGUAGE_KEY) + ');if(ok(v))c=v}catch(e){}' +
  'd.dir=c==="he"?"rtl":"ltr";d.dataset.languageChoice=c;d.lang=c==="pt"?"pt-BR":c==="zh"?"zh-CN":c})();';

export function translate(locale: Locale, key: string, params?: Record<string, string | number>): string {
  const template: string = catalogs[locale][key as MessageKey] ?? catalogs.en[key as MessageKey] ?? en[key as EnglishKey] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

// English is retained for older call sites and source-oriented tests.
export function t(key: MessageKey | string, params?: Record<string, string | number>): string {
  return translate("en", key, params);
}
