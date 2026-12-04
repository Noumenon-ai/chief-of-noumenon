import { request, type Agent } from "@/lib/api";
import type { TeamTemplateList, TemplateTeam, TeamsOverview } from "@/lib/teams";

export type TeamAgent = Agent & { is_lead: boolean; state: string; delegation_enabled: boolean; created_by_agent_id?: number | null; instructions_reviewed?: boolean };
export type TeamState = { enabled?: boolean; team: { id: number; name: string; lead_agent_id: number | null; position?: number } | null; agents: TeamAgent[]; limits: Record<string, number>; lead_ready: { ok: boolean; reason?: string | null } };
export type SharedApproval = { id: string; thread_id: number; turn_id: number; tool: string; summary: string | null; input: Record<string, unknown>; kind: string | null; status: "pending" | "allowed" | "denied" | "expired" | "cancelled" };
export type TeamJob = { id: number; root_id: number | null; parent_id: number | null; depth: number; kind?: string; reply?: string; requester_agent_id: number; requester_thread_id: number | null; assignee_agent_id: number; assignee_thread_id: number | null; mode: string; brief: string; status: string; created_at: string; started_at: string | null; finished_at: string | null; result?: string | null; outcome?: string | null; outcome_detail?: string | null; question?: string | null; children?: TeamJob[]; approvals?: SharedApproval[] };
export type RoomMember = { agent_id: number; name: string; held: boolean; member_thread_id: number | null };
export type RoomDispatch = { id: number; agent_id: number; status: string; reason: string; turn_id: number | null; error_code: string | null };
export type Room = { id: number; team_id?: number | null; name: string; bulletin: string; thread_id: number; default_responder_kind: "member" | "everyone" | "mentions"; default_responder_agent_id: number | null; last_read_seq: number; last_seq: number; unread: number; members: RoomMember[]; dispatches: RoomDispatch[] };
export type RoomMessage = { seq: number; text: string; author?: { kind: string; agent_id?: number; label?: string }; source?: { thread_id?: number; routine_id?: number } | null; created_at: string };
export type RoomInput = { name: string; member_ids: number[]; bulletin?: string; default_responder_kind?: Room["default_responder_kind"]; default_responder_agent_id?: number | null };
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const patch = (body: unknown): RequestInit => ({ method: "PATCH", body: JSON.stringify(body) });
// The team an owner request is about. Left out, the server means the first team.
const of = (path: string, teamId?: number | null) => teamId == null ? path : `${path}${path.includes("?") ? "&" : "?"}team_id=${teamId}`;

export const collaboration = {
  team: (teamId?: number | null) => request<TeamState>(of("/team", teamId)),
  teams: () => request<TeamsOverview>("/teams"),
  createTeam: (name: string, lead_agent_id: number) => request<TeamState>("/teams", post({ name, lead_agent_id })),
  teamTemplates: (language: "en" | "he", signal?: AbortSignal) => request<TeamTemplateList>(`/teams/templates?language=${language}`, { signal }),
  createTeamFromTemplate: (template_id: string, name: string, language: "en" | "he") => request<TeamState & { template?: TemplateTeam }>("/teams/from-template", post({ template_id, name, language })),
  renameTeam: (teamId: number, name: string) => request<TeamState>(`/teams/${teamId}`, patch({ name })),
  deleteTeam: (teamId: number) => request<void>(`/teams/${teamId}`, { method: "DELETE" }),
  lead: (agent_id: number, teamId?: number | null) => request<TeamState>("/team/lead", post(teamId == null ? { agent_id } : { agent_id, team_id: teamId })),
  clearLead: (id: number, teamId?: number | null) => request<TeamState>(of(`/team/lead?agent_id=${id}`, teamId), { method: "DELETE" }),
  setupReceipt: (id: string) => request<{ state: string; undo_available: boolean; undo_reason: string | null }>(`/team/setup/${encodeURIComponent(id)}`),
  addMember: (agent_id: number, teamId?: number | null) => request<unknown>(of("/team/members", teamId), post({ agent_id })),
  removeMember: (id: number, teamId?: number | null) => request<void>(of(`/team/members/${id}`, teamId), { method: "DELETE" }),
  delegation: (id: number, delegation_enabled: boolean, teamId?: number | null) => request<unknown>(of(`/team/members/${id}`, teamId), patch({ delegation_enabled })),
  undoCreate: (id: number) => request<{ removed: string }>(`/team/agents/${id}/undo-create`, post({})),
  undoState: (id: number) => request<{ available: boolean }>(`/team/agents/${id}/undo-state`),
  undoSetup: (requestId: string) => request<{ state: string }>(`/team/setup/${encodeURIComponent(requestId)}/undo`, post({})),
  jobs: (teamId?: number | null) => request<TeamJob[]>(of("/team/jobs", teamId)),
  job: (id: number) => request<TeamJob>(`/team/jobs/${id}`),
  cancelJob: (id: number) => request<void>(`/team/jobs/${id}/cancel`, post({})),
  activity: (teamId?: number | null) => request<{ id: number; kind: string; agent_id?: number; job_id?: number; thread_id?: number; created_at: string }[]>(of("/team/activity", teamId)),
  rooms: (teamId?: number | null) => request<Room[]>(of("/rooms", teamId)),
  room: (id: number) => request<Room>(`/rooms/${id}`),
  createRoom: (input: RoomInput) => request<Room>("/rooms", post(input)),
  saveRoom: (id: number, input: Partial<RoomInput> & { expected_member_ids?: number[] }) => request<Room>(`/rooms/${id}`, patch(input)),
  deleteRoom: (id: number) => request<void>(`/rooms/${id}`, { method: "DELETE" }),
  messages: (id: number) => request<RoomMessage[]>(`/rooms/${id}/messages`),
  postMessage: (id: number, text: string) => request<{ seq: number }>(`/rooms/${id}/messages`, post({ text })),
  readRoom: (id: number, seq: number) => request<void>(`/rooms/${id}/read`, post({ seq })),
  holdMember: (room: number, agent: number, held: boolean) => request<unknown>(`/rooms/${room}/members/${agent}`, patch({ held })),
  stopRoom: (room: number, agent_id?: number) => request<void>(`/rooms/${room}/stop`, post({ agent_id })),
  retryDispatch: (room: number, dispatch: number) => request<unknown>(`/rooms/${room}/dispatches/${dispatch}/retry`, post({})),
  roomApprovals: (id: number) => request<SharedApproval[]>(`/rooms/${id}/approvals`),
};
