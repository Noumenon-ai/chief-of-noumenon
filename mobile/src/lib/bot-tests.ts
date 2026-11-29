export type BotTest = { id: number; agent_id: number; name: string; thread_id: number | null; status: string; sample: string; answer: string; missing_apps: string[]; finished_at: string | null; current: boolean; routine_ids: number[] };
export type SetupTeam = { enabled: boolean; team: { lead_agent_id: number } | null; lead_ready: { ok: boolean; reason?: string } };
export type BotTemplate = { id: string; name: string; role: string; description: string; instructions: string; available: boolean };
