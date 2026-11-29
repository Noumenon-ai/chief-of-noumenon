export type WorkspaceJob = {
  id: number; thread_id: number; status: string; goal: string;
  plan: string | null; summary: string | null; error: string | null;
  can_review: boolean; checkpoint_deleted_at: string | null;
};
