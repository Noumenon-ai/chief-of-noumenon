import { ApiError, describeApiError, describeFileError, type ThreadEvent } from '@/lib/api';
import { createDemoClient } from '@/lib/demo-api';
import { DEMO_CONTENT } from '@/lib/demo-content';
import { demoText } from '@/lib/demo-messages';
import { applyEvents, emptyTranscript, pendingApprovals, type Transcript } from '@/lib/transcript';

const REPLY = 'This is the demo, so nothing was sent to a bot. Pair the app with your own Chief server to talk to your real bots.';

// Any way out to a network fails the test that used it.
const network = {
  fetch: jest.fn(() => {
    throw new Error('the demo called fetch');
  }),
  XMLHttpRequest: jest.fn(() => {
    throw new Error('the demo made an XMLHttpRequest');
  }),
  WebSocket: jest.fn(() => {
    throw new Error('the demo opened a WebSocket');
  }),
  EventSource: jest.fn(() => {
    throw new Error('the demo opened an EventSource');
  }),
};
const globals = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};

beforeEach(() => {
  for (const [name, stand] of Object.entries(network)) {
    saved[name] = globals[name];
    stand.mockClear();
    globals[name] = stand;
  }
});

afterEach(() => {
  for (const stand of Object.values(network)) expect(stand).not.toHaveBeenCalled();
  for (const name of Object.keys(network)) globals[name] = saved[name];
});

/** Follows a conversation the way the chat screen does: every event goes through the transcript reducer. */
function follow(client: ReturnType<typeof createDemoClient>, threadId: number) {
  const controller = new AbortController();
  const seen: ThreadEvent[] = [];
  const connections: string[] = [];
  let transcript: Transcript = emptyTranscript();
  const typed: string[] = [];
  void client.follow({
    threadId,
    after: 0,
    signal: controller.signal,
    onConnection: (state) => connections.push(state),
    onEvents: (events) => {
      seen.push(...events);
      transcript = applyEvents(transcript, events);
      if (transcript.typing !== null) typed.push(transcript.typing);
    },
  });
  return { stop: () => controller.abort(), seen, connections, typed, transcript: () => transcript };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 400 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(check()).toBe(true);
};

describe('the demo client', () => {
  it('lists three sample conversations, newest first, with times counted back from now', async () => {
    const now = new Date('2031-03-04T12:00:00Z');
    const { api } = createDemoClient({ now: () => now });
    const threads = await api.listThreads();
    expect(threads.map((thread) => thread.title)).toEqual(['Reply about Thursday', 'Plan for the week', 'Who is on the team']);
    expect(threads.map((thread) => now.getTime() - new Date(thread.updated_at).getTime())).toEqual([2 * 60_000, 180 * 60_000, 2880 * 60_000]);
    expect(new Set(threads.map((thread) => thread.id)).size).toBe(3);
  });

  it('lists two sample bots, Chief who leads and Inbox who drafts replies', async () => {
    const { api } = createDemoClient();
    const agents = await api.listAgents();
    expect(agents.map((agent) => [agent.name, agent.title])).toEqual([
      ['Chief', 'Leads the team'],
      ['Inbox', 'Drafts replies'],
    ]);
    expect((await api.getAgent(agents[1].id)).name).toBe('Inbox');
    await expect(api.getAgent(99)).rejects.toMatchObject({ status: 404 });
    expect((await api.listEngines()).map((engine) => engine.label)).toEqual(['Sample engine']);
  });

  it('shows the sample conversation through the transcript: an exchange, a tool receipt, Hebrew, and one waiting request', async () => {
    const client = createDemoClient();
    const [first] = await client.api.listThreads();
    const view = follow(client, first.id);
    const items = view.transcript().items;
    expect(view.connections).toEqual(['live']);
    expect(items.map((item) => item.kind)).toEqual(['user', 'tool', 'assistant', 'user', 'assistant', 'approval']);
    expect(items[1]).toMatchObject({ kind: 'tool', state: 'done', summary: 'Read 3 new messages' });
    expect(items[3]).toMatchObject({ kind: 'user', text: expect.stringMatching(/[֐-׿]/) });
    expect(items[4]).toMatchObject({ kind: 'assistant', text: expect.stringMatching(/[֐-׿]/) });
    expect(pendingApprovals(items)).toEqual([expect.objectContaining({ summary: 'Inbox wants to send a reply', tool: 'send_reply', status: 'pending' })]);
    expect(Object.keys(pendingApprovals(items)[0].input)).toEqual(['to', 'subject', 'message']);
    // The screen knows it has caught up when the transcript reaches the thread's last event.
    expect((await client.api.getThread(first.id)).last_seq).toBe(view.transcript().lastSeq);
    expect((await client.api.listEvents(first.id, 0)).events).toHaveLength(view.seen.length);
    view.stop();
  });

  it.each([
    ['allow', 'allowed', DEMO_CONTENT.en.allowed],
    ['deny', 'denied', DEMO_CONTENT.en.denied],
  ] as const)('resolves the request on %s with the usual receipt, and sends nothing', async (decision, status, words) => {
    const client = createDemoClient();
    const [first] = await client.api.listThreads();
    const view = follow(client, first.id);
    const waiting = pendingApprovals(view.transcript().items)[0];
    expect(await client.api.answerApproval(first.id, waiting.approvalId, decision)).toEqual({ status, decision });
    const items = view.transcript().items;
    expect(pendingApprovals(items)).toEqual([]);
    // The row the chat draws as "You allowed" or "You denied".
    expect(items.find((item) => item.kind === 'approval')).toMatchObject({ status });
    expect(items[items.length - 1]).toMatchObject({ kind: 'assistant', text: words });
    expect(view.transcript().runningTurnId).toBeNull();
    await expect(client.api.answerApproval(first.id, waiting.approvalId, decision)).rejects.toMatchObject({ status: 409, errorCode: 'approval_not_waiting' });
    view.stop();
  });

  it('answers a message with the one fixed reply, typed a piece at a time like a real answer', async () => {
    const client = createDemoClient({ wordMs: 1 });
    const thread = await client.api.createThread();
    const view = follow(client, thread.id);
    expect(view.transcript().items).toEqual([]);
    await client.api.sendTurn(thread.id, 'Hello there');
    expect(view.transcript().items).toEqual([expect.objectContaining({ kind: 'user', text: 'Hello there' })]);
    expect(view.transcript().runningTurnId).not.toBeNull();
    await expect(client.api.sendTurn(thread.id, 'again')).rejects.toMatchObject({ status: 409, errorCode: 'turn_running' });
    await until(() => view.transcript().runningTurnId === null);
    // It arrived as typing text that grew, then as the stored message that replaces it.
    expect(view.seen.filter((event) => event.type === 'text.delta').length).toBeGreaterThan(5);
    expect(view.typed[0].length).toBeLessThan(REPLY.length);
    expect(view.typed[view.typed.length - 1]).toBe(REPLY);
    expect(view.transcript().typing).toBeNull();
    expect(view.transcript().items[1]).toEqual(expect.objectContaining({ kind: 'assistant', text: REPLY, incomplete: false }));
    expect(DEMO_CONTENT.en.reply).toBe(REPLY);
    // A new conversation is named after its first message and moves to the top of the list.
    expect((await client.api.listThreads())[0]).toMatchObject({ id: thread.id, title: 'Hello there' });
    view.stop();
  });

  it('gives a new conversation with a bot the same reply', async () => {
    const client = createDemoClient({ wordMs: 1 });
    const [chief] = await client.api.listAgents();
    const thread = await client.api.createThread(chief.id);
    expect(thread).toMatchObject({ agent_id: chief.id, title: null, last_seq: 0 });
    const view = follow(client, thread.id);
    await client.api.sendTurn(thread.id, 'Hi');
    await until(() => view.transcript().runningTurnId === null);
    expect(view.transcript().items[1]).toMatchObject({ kind: 'assistant', text: REPLY });
    view.stop();
  });

  it('stops a reply part way', async () => {
    const client = createDemoClient({ wordMs: 5 });
    const thread = await client.api.createThread();
    const view = follow(client, thread.id);
    await client.api.sendTurn(thread.id, 'Hello');
    await until(() => (view.transcript().typing ?? '').length > 0);
    await client.api.stopTurn(thread.id);
    const items = view.transcript().items;
    expect(view.transcript().runningTurnId).toBeNull();
    expect(items[1]).toMatchObject({ kind: 'assistant', incomplete: true });
    expect(REPLY.startsWith((items[1] as { text: string }).text)).toBe(true);
    expect(items[2]).toMatchObject({ kind: 'turn_end', status: 'cancelled' });
    await expect(client.api.stopTurn(thread.id)).rejects.toMatchObject({ status: 409, errorCode: 'no_running_turn' });
    // Nothing more arrives after a stop.
    const count = view.seen.length;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(view.seen).toHaveLength(count);
    view.stop();
  });

  it('withdraws the waiting request when its turn is stopped', async () => {
    const client = createDemoClient();
    const [first] = await client.api.listThreads();
    const view = follow(client, first.id);
    await client.api.stopTurn(first.id);
    expect(view.transcript().items.find((item) => item.kind === 'approval')).toMatchObject({ status: 'cancelled' });
    view.stop();
  });

  it('catches a late follower up, and shows what was typed so far', async () => {
    const client = createDemoClient({ wordMs: 5 });
    const thread = await client.api.createThread();
    const early = follow(client, thread.id);
    await client.api.sendTurn(thread.id, 'Hello');
    await until(() => (early.transcript().typing ?? '').length > 0);
    const late = follow(client, thread.id);
    expect(late.transcript().items).toEqual([expect.objectContaining({ kind: 'user', text: 'Hello' })]);
    expect(late.transcript().typing).toBe(early.transcript().typing);
    early.stop();
    late.stop();
    client.dispose();
  });

  it('says plainly what is not part of the demo instead of faking it', async () => {
    const { api } = createDemoClient();
    const [first] = await api.listThreads();
    const refused = [
      () => api.uploadAttachment(first.id, { name: 'a.txt', mime: 'text/plain', bytes: new Uint8Array(1) }),
      () => api.sendTurn(first.id, 'with a file', ['file-id']),
      () => api.createAgent({ name: 'New' }),
      () => api.updateAgent(1, { name: 'Other' }),
      () => api.duplicateAgent(1),
      () => api.listFiles(first.id),
      () => api.previewFile(first.id, 'notes.txt'),
      () => api.createRoom({}),
      () => api.postRoomMessage(1, 'hi'),
      () => api.runRole(1, 'report'),
      () => api.answerJob(1, 'approve'),
    ];
    for (const call of refused) {
      const error = await call().then(
        () => null,
        (err: unknown) => err,
      );
      expect(error).toBeInstanceOf(ApiError);
      expect(describeApiError(error)).toMatch(/not available in the demo/);
    }
    expect(describeApiError(await api.uploadAttachment(first.id, { name: 'a.txt', mime: 'text/plain', bytes: new Uint8Array(1) }).catch((err: unknown) => err))).toBe(demoText('demo.attach'));
    expect(describeFileError(await api.listFiles(first.id).catch((err: unknown) => err))).toBe(demoText('demo.notAvailable'));
    // What the demo simply has none of is empty, not an error.
    expect(await api.listRooms()).toEqual([]);
    expect(await api.listRoles()).toEqual([]);
    expect(await api.listJobs(first.id)).toEqual([]);
    expect(await api.awaySummary()).toEqual({ items: [], total: 0, more: 0 });
    expect(await api.recordActivity()).toBeUndefined();
    expect(api.session).toEqual({ server: '', token: '' });
  });

  it('searches the sample conversations in memory', async () => {
    const { api } = createDemoClient();
    const page = await api.searchConversations('thursday');
    expect(page.hits.length).toBeGreaterThan(1);
    expect(page.hits[0]).toMatchObject({ kind: 'title', thread_title: 'Reply about Thursday', seq: null });
    for (const hit of page.hits) expect(hit.snippet.slice(hit.highlights[0][0], hit.highlights[0][0] + hit.highlights[0][1]).toLowerCase()).toBe('thursday');
    expect((await api.searchConversations('zebra crossing')).hits).toEqual([]);
  });

  it('starts from the same sample content every time, and keeps nothing', async () => {
    const one = createDemoClient();
    await one.api.createThread();
    expect(await one.api.listThreads()).toHaveLength(4);
    one.dispose();
    expect(await createDemoClient().api.listThreads()).toHaveLength(3);
  });

  it('speaks Hebrew on a Hebrew phone', async () => {
    const { api } = createDemoClient({ language: 'he' });
    expect((await api.listThreads())[0].title).toBe(DEMO_CONTENT.he.conversations[0].title);
    expect(describeApiError(await api.createAgent({}).catch((err: unknown) => err))).toBe(demoText('demo.notAvailable', 'he'));
  });
});
