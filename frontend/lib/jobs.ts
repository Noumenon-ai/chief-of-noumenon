import { request, requestBlobUrl } from "./api";

export type Job = {
  id: number; thread_id: number; agent_id: number; work_item_id: number | null;
  goal: string; workspace: string; status: string; approval_mode: string;
  plan: string | null; summary: string | null; outcome: string | null; error: string | null;
  skipped: number; changed: number; can_review: boolean;
  checkpoint_at: string | null; checkpoint_deleted_at: string | null;
  created_at: string; finished_at: string | null;
};
export type JobFileVersion = { kind: string; size: number; mode: number; mtime_ns: number; sha256?: string; skipped?: string; target?: string };
export type JobFile = { id: number; path: string; before: JobFileVersion | null; after: JobFileVersion | null; change: string | null; undo: string | null };
export const jobs = {
  list: (threadId?: number, beforeId?: number) => request<Job[]>(`/jobs?limit=100${threadId ? `&thread_id=${threadId}` : ""}${beforeId ? `&before_id=${beforeId}` : ""}`),
  get: (id: number) => request<Job>(`/jobs/${id}`),
  create: (input: { thread_id: number; agent_id: number; work_item_id?: number; goal: string; attachment_ids: string[]; request_key: string }) => request<Job>("/jobs", { method: "POST", body: JSON.stringify(input) }),
  act: (id: number, action: "approve" | "change" | "cancel" | "accept" | "undo", correction?: string) => request<Job>(`/jobs/${id}/${action}`, { method: "POST", body: JSON.stringify(correction ? { correction } : {}) }),
  files: (id: number, offset = 0, all = false) => request<{ total: number; files: JobFile[] }>(`/jobs/${id}/files?offset=${offset}&changes_only=${!all}`),
  diff: (id: number, file: number) => request<{ text: string | null; reason: string | null; truncated: boolean }>(`/jobs/${id}/files/${file}/diff`),
  download: (id: number, file: number) => requestBlobUrl(`/jobs/${id}/files/${file}/download`),
};
