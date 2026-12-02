// The demo's stand-in for a paired server (docs/MOBILE.md, "Demo mode"): the same calls the screens make
// (`Api`, lib/api.ts) and the same event stream (`followThread`, lib/sse.ts), answered from the sample content
// in memory. Plain TypeScript with no React Native imports.
//
// It makes no request of any kind: this file imports nothing that can reach a network, and nothing it keeps
// outlives the object. A call the demo has no sample for is refused in plain words instead of being faked.

import type { Agent } from './agents';
import { ApiError, type Api, type Thread, type ThreadDetail, type ThreadEvent } from './api';
import { DEMO_CONTENT, DEMO_TOOL, type DemoBotKey, type DemoLanguage } from './demo-content';
import { demoText } from './demo-messages';
import type { Engine } from './engines';
import { SEARCH_PAGE_SIZE, type SearchHit, type SearchPage } from './search';
import type { FollowOptions } from './sse';

/** What a screen's stream needs; the demo has no session to send and nobody to revoke it. */
export type Follow = (options: Pick<FollowOptions, 'threadId' | 'after' | 'signal' | 'onEvents' | 'onConnection'>) => Promise<void>;

export type DemoClient = { api: Api; follow: Follow; dispose: () => void };

type Listener = (events: ThreadEvent[]) => void;

type RunningTurn =
  | { id: number; kind: 'approval'; approvalId: string }
  | { id: number; kind: 'reply'; typed: string; timer: ReturnType<typeof setInterval> };

type Live = { thread: Thread; events: ThreadEvent[]; listeners: Set<Listener>; turn: RunningTurn | null };

const BOT_IDS: Record<DemoBotKey, number> = { chief: 1, inbox: 2 };
const ENGINE_ID = 'demo';
/** How long each word of the answer takes to appear. */
const WORD_MS = 60;
const TITLE_CHARS = 60;
/** An answer to a request is confirmed once the chat has drawn it (use-thread.ts applies events in 40 ms batches). */
const SETTLE_MS = 80;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function createDemoClient(options: { language?: DemoLanguage; now?: () => Date; wordMs?: number; settleMs?: number } = {}): DemoClient {
  const language = options.language ?? 'en';
  const content = DEMO_CONTENT[language];
  const now = options.now ?? (() => new Date());
  const wordMs = options.wordMs ?? WORD_MS;
  const settleMs = options.settleMs ?? SETTLE_MS;
  const ago = (minutes: number) => new Date(now().getTime() - minutes * 60_000).toISOString();

  const notInDemo = () => new ApiError(403, 'demo', demoText('demo.notAvailable', language));
  const refuse = async (): Promise<never> => {
    throw notInDemo();
  };

  const agents: Agent[] = (Object.keys(BOT_IDS) as DemoBotKey[]).map((key) => ({
    id: BOT_IDS[key],
    name: content.bots[key].name,
    title: content.bots[key].title,
    description: content.bots[key].description,
    provider: ENGINE_ID,
    model: null,
    approval_mode: 'ask',
    pinned: key === 'chief',
    instructions: content.bots[key].instructions,
    memory_enabled: true,
    workspace_path: null,
    fallback_provider: null,
    fallback_model: null,
    archived_at: null,
  }));

  const engines: Engine[] = [{ id: ENGINE_ID, label: content.engine, available: true, reason: null, models: [], defaultModel: null, customModels: false, computers: false, limit: null }];

  const threads = new Map<number, Live>();
  let turns = 0;
  let disposed = false;

  const emit = (live: Live, events: ThreadEvent[]) => {
    for (const listener of [...live.listeners]) listener(events);
  };

  /** Stores an event, as a server would, and tells whoever follows the conversation. */
  const store = (live: Live, type: string, data: Record<string, unknown>, turnId: number, at?: string) => {
    const event: ThreadEvent = { seq: live.events.length + 1, type, turn_id: turnId, data };
    live.events.push(event);
    live.thread.last_seq = live.events.length;
    live.thread.updated_at = at ?? now().toISOString();
    emit(live, [event]);
  };

  const open = (agentId: number | null, title: string | null, at: string): Live => {
    const id = threads.size + 1;
    const thread: Thread = { id, title, provider: ENGINE_ID, model: null, session_state: 'active', agent_id: agentId, workspace_path: null, last_seq: 0, archived_at: null, created_at: at, updated_at: at };
    const live: Live = { thread, events: [], listeners: new Set(), turn: null };
    threads.set(id, live);
    return live;
  };

  // The sample conversations, oldest first so the newest gets the highest id, as on a server.
  for (const conversation of [...content.conversations].reverse()) {
    const at = ago(conversation.minutesAgo);
    const live = open(BOT_IDS[conversation.bot], conversation.title, at);
    for (const steps of conversation.turns) {
      const turnId = ++turns;
      let waiting = false;
      for (const step of steps) {
        if (step.type === 'user') store(live, 'turn.started', { prompt_text: step.text, attachments: [] }, turnId, at);
        else if (step.type === 'assistant') store(live, 'assistant.message', { text: step.text }, turnId, at);
        else if (step.type === 'tool') {
          const callId = `demo-call-${live.thread.id}-${live.events.length + 1}`;
          store(live, 'tool.started', { call_id: callId, name: 'read_mail', summary: step.summary }, turnId, at);
          store(live, 'tool.completed', { call_id: callId, ok: true }, turnId, at);
        } else {
          const approvalId = `demo-approval-${live.thread.id}`;
          store(live, 'approval.requested', { approval_id: approvalId, tool: DEMO_TOOL, kind: 'other', summary: step.summary, input: step.input }, turnId, at);
          live.turn = { id: turnId, kind: 'approval', approvalId };
          waiting = true;
        }
      }
      if (!waiting) store(live, 'turn.completed', {}, turnId, at);
    }
  }

  const find = (id: number): Live => {
    const live = threads.get(id);
    if (!live) throw new ApiError(404, null, '');
    return live;
  };

  const detail = (live: Live): ThreadDetail => ({ ...live.thread, active_turn_id: live.turn?.id ?? null });

  const newest = () => [...threads.values()].sort((a, b) => b.thread.updated_at.localeCompare(a.thread.updated_at) || b.thread.id - a.thread.id);

  const search = (query: string): SearchHit[] => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits: SearchHit[] = [];
    const consider = (live: Live, kind: string, snippet: string, seq: number | null, turnId: number | null) => {
      const lower = snippet.toLowerCase();
      if (!words.length || !words.every((word) => lower.includes(word))) return;
      hits.push({ thread_id: live.thread.id, thread_title: live.thread.title, agent_id: live.thread.agent_id ?? null, archived: false, kind, at: live.thread.updated_at, snippet, highlights: words.map((word) => [lower.indexOf(word), word.length]), seq, turn_id: turnId });
    };
    for (const live of newest()) {
      if (live.thread.title) consider(live, 'title', live.thread.title, null, null);
      for (const event of live.events) {
        if (event.type === 'turn.started') consider(live, 'user', text(event.data.prompt_text), event.seq ?? null, event.turn_id ?? null);
        else if (event.type === 'assistant.message') consider(live, 'assistant', text(event.data.text), event.seq ?? null, event.turn_id ?? null);
      }
    }
    return hits;
  };

  const api: Api = {
    // The demo has no server and no token; nothing reads these.
    session: { server: '', token: '' },
    recordActivity: async () => undefined,
    awaySummary: async () => ({ items: [], total: 0, more: 0 }),
    dismissAway: async () => undefined,
    attentionEvents: async () => ({ items: [], total: 0, more: 0 }),
    setupTeam: async () => ({ enabled: false, team: null, lead_ready: { ok: false, reason: demoText('demo.notAvailable', language) } }),
    botTemplates: async () => ({ templates: [] }),
    botTest: refuse,
    botTestStatus: async () => null,
    answerBotTest: refuse,
    answerChatCard: refuse,
    listJobs: async () => [],
    answerJob: refuse,
    listThreads: async () => newest().map((live) => ({ ...live.thread })),
    searchConversations: async (query: string, offset = 0, limit = SEARCH_PAGE_SIZE): Promise<SearchPage> => {
      const hits = search(query);
      const hasMore = offset + limit < hits.length;
      return { query, hits: hits.slice(offset, offset + limit), hasMore, nextOffset: hasMore ? offset + limit : null };
    },
    createThread: async (agentId?: number) => {
      if (agentId !== undefined && !agents.some((agent) => agent.id === agentId)) throw new ApiError(404, null, '');
      return { ...open(agentId ?? null, null, now().toISOString()).thread };
    },
    listAgents: async () => agents.map((agent) => ({ ...agent })),
    getAgent: async (id: number) => {
      const agent = agents.find((entry) => entry.id === id);
      if (!agent) throw new ApiError(404, null, '');
      return { ...agent };
    },
    createAgent: refuse,
    updateAgent: refuse,
    duplicateAgent: refuse,
    listRoles: async () => [],
    roleItems: async () => [],
    addRoleItem: refuse,
    runRole: refuse,
    roleState: refuse,
    listEngines: async () => engines.map((engine) => ({ ...engine })),
    getThread: async (id: number) => detail(find(id)),
    listEvents: async (id: number, after: number, limit = 500) => {
      const rest = find(id).events.filter((event) => (event.seq ?? 0) > after);
      const events = rest.slice(0, limit);
      return { events, next_after: events.length ? (events[events.length - 1].seq ?? after) : after, has_more: rest.length > events.length };
    },
    sendTurn: async (id: number, prompt: string, attachmentIds: string[] = []) => {
      const live = find(id);
      if (attachmentIds.length) throw new ApiError(403, 'demo', demoText('demo.attach', language));
      if (live.turn) throw new ApiError(409, 'turn_running', '');
      const turnId = ++turns;
      if (!live.thread.title) live.thread.title = prompt.length > TITLE_CHARS ? `${prompt.slice(0, TITLE_CHARS)}…` : prompt;
      store(live, 'turn.started', { prompt_text: prompt, attachments: [] }, turnId);
      // The one fixed answer, a word at a time, as a typed answer arrives from a server.
      const words = content.reply.split(' ');
      let at = 0;
      const turn: Extract<RunningTurn, { kind: 'reply' }> = {
        id: turnId,
        kind: 'reply',
        typed: '',
        timer: setInterval(() => {
          if (at < words.length) {
            const chunk = `${at ? ' ' : ''}${words[at++]}`;
            turn.typed += chunk;
            emit(live, [{ type: 'text.delta', turn_id: turnId, data: { text: chunk } }]);
            return;
          }
          clearInterval(turn.timer);
          live.turn = null;
          store(live, 'assistant.message', { text: content.reply }, turnId);
          store(live, 'turn.completed', {}, turnId);
        }, wordMs),
      };
      live.turn = turn;
      return { id: turnId };
    },
    uploadAttachment: async () => {
      throw new ApiError(403, 'demo', demoText('demo.attach', language));
    },
    attachmentSource: () => ({ uri: '', headers: { Authorization: '' } }),
    listFiles: refuse,
    previewFile: refuse,
    fileSource: () => ({ uri: '', headers: { Authorization: '' } }),
    stopTurn: async (id: number) => {
      const live = find(id);
      const turn = live.turn;
      if (!turn) throw new ApiError(409, 'no_running_turn', '');
      live.turn = null;
      if (turn.kind === 'reply') {
        clearInterval(turn.timer);
        if (turn.typed) store(live, 'assistant.message', { text: turn.typed, incomplete: true }, turn.id);
      }
      // A stopped turn withdraws a request that was still waiting (transcript.ts closes it).
      store(live, 'turn.cancelled', {}, turn.id);
      return { turn_id: turn.id };
    },
    listRooms: async () => [],
    getRoom: async () => {
      throw new ApiError(404, null, 'room');
    },
    postRoomMessage: refuse,
    stopRoom: refuse,
    createRoom: refuse,
    updateRoom: refuse,
    deleteRoom: refuse,
    holdRoomMember: refuse,
    markRoomRead: refuse,
    listRoomApprovals: async () => [],
    listThreadApprovals: async () => [],
    answerApproval: async (threadId: number, approvalId: string, decision: 'allow' | 'deny') => {
      const live = find(threadId);
      const turn = live.turn;
      if (!turn || turn.kind !== 'approval' || turn.approvalId !== approvalId) throw new ApiError(409, 'approval_not_waiting', '');
      live.turn = null;
      const status = decision === 'allow' ? 'allowed' : 'denied';
      // The same events a server stores, so the card resolves to the usual receipt line. Nothing is sent anywhere.
      store(live, 'approval.resolved', { approval_id: approvalId, status }, turn.id);
      store(live, 'assistant.message', { text: decision === 'allow' ? content.allowed : content.denied }, turn.id);
      store(live, 'turn.completed', {}, turn.id);
      // The card would otherwise say it is waiting for a server; by now the receipt line has replaced it.
      if (settleMs > 0) await new Promise((resolve) => setTimeout(resolve, settleMs));
      return { status, decision };
    },
  };

  const follow: Follow = ({ threadId, after, signal, onEvents, onConnection }) =>
    new Promise<void>((resolve) => {
      const live = threads.get(threadId);
      if (signal.aborted || disposed || !live) return resolve();
      onConnection('live');
      const missed = live.events.filter((event) => (event.seq ?? 0) > after);
      if (missed.length) onEvents(missed);
      // Joining while an answer is being typed: what was typed so far, in one piece.
      if (live.turn?.kind === 'reply' && live.turn.typed) onEvents([{ type: 'text.delta', turn_id: live.turn.id, data: { mode: 'replace', text: live.turn.typed } }]);
      live.listeners.add(onEvents);
      signal.addEventListener('abort', () => {
        live.listeners.delete(onEvents);
        resolve();
      });
    });

  const dispose = () => {
    disposed = true;
    for (const live of threads.values()) {
      if (live.turn?.kind === 'reply') clearInterval(live.turn.timer);
      live.turn = null;
      live.listeners.clear();
    }
  };

  return { api, follow, dispose };
}
