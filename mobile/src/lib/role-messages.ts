export const roleMessages = {
  "roles.checkinNow": "Check in now", "roles.reportNow": "Report now",
  "roles.runOff": "This job is Off. Turn it on before running it.", "roles.runQueued": "Run queued. Follow its progress in the job's tasks or report.",
  "roles.missingApp": "Connect or grant {app} in Apps",
  "roles.job": "Job", "roles.overview": "Team at work", "roles.empty": "No standing jobs yet. Add a job in bot settings.",
  "roles.noJob": "Give this bot a standing job", "roles.loading": "Loading jobs…", "roles.error": "Could not load or save this job. Try again.",
  "roles.retry": "Retry", "roles.saved": "Job saved. Status unchanged.", "roles.updated": "Job updated.",
  "roles.title": "Job title", "roles.duties": "Standing duties (one per line)", "roles.timezone": "Owner time zone",
  "roles.hours": "Working hours", "roles.anyTime": "Any time", "roles.start": "Start", "roles.end": "End", "roles.days": "Working days",
  "roles.day.0": "Sunday", "roles.day.1": "Monday", "roles.day.2": "Tuesday", "roles.day.3": "Wednesday", "roles.day.4": "Thursday", "roles.day.5": "Friday", "roles.day.6": "Saturday",
  "roles.checkin": "Check-in schedule", "roles.interval": "Interval", "roles.weekdays": "Selected days", "roles.cron": "Cron", "roles.once": "Once", "roles.manual": "Manual",
  "roles.minutes": "Every (minutes)", "roles.expression": "Cron expression", "roles.at": "Date and time", "roles.time": "Time", "roles.max": "Items per check-in",
  "roles.report": "Report schedule", "roles.daily": "Daily", "roles.weekly": "Weekly", "roles.reportDay": "Report day", "roles.reportTime": "Report time",
  "roles.save": "Save job", "roles.remove": "Remove job", "roles.off": "Off", "roles.on": "On", "roles.paused": "Paused", "roles.pause": "Pause", "roles.stop": "Turn off",
  "roles.switch": "Job status", "roles.confirm": "Confirm and turn on", "roles.cancel": "Cancel", "roles.confirmHelp": "This bot will wake on the check-in schedule, work within its hours on up to {count} assigned items, and report on the schedule below. Approvals wait for you. The laptop must be running.",
  "roles.todos": "To-dos", "roles.noTodos": "No open to-dos. Add one to Backlog, then move it to Ready on the Tasks board.", "roles.add": "Add to Backlog", "roles.todoTitle": "New to-do", "roles.tasks": "Open Tasks board",
  "roles.priority": "Priority for {title}", "roles.low": "Low", "roles.normal": "Normal", "roles.high": "High", "roles.urgent": "Urgent",
  "roles.backlog": "Backlog", "roles.ready": "Ready", "roles.doing": "In progress", "roles.waiting": "Waiting", "roles.review": "Review",
  "roles.next": "Next check-in", "roles.none": "Not scheduled", "roles.counts": "{open} open to-dos · {waiting} waiting for you", "roles.lastReport": "Last report",
  "roles.preset": "Apply {name} preset", "roles.presets": "Suggested starter jobs", "roles.apps": "Review connected apps", "roles.appsHelp": "Jobs use only the apps already granted to this bot. Review or connect missing apps in Connected apps.",
  "roles.readOnly": "Bot management access is required to change job settings.", "roles.history": "Open execution", "roles.settings": "Job settings",
} as const;

export function roleText(key: string, params: Record<string, string | number> = {}): string {
  let text: string = roleMessages[key as keyof typeof roleMessages] ?? key;
  for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value));
  return text;
}
