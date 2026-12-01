import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BotTestCard } from '@/components/bot-test-card';
import { BotCreationChooser } from '@/components/bot-creation-chooser';
import { applyEvent, emptyTranscript } from '@/lib/transcript';
import type { ThreadEvent } from '@/lib/api';

const mockPush = jest.fn();
let mockScopes = ['chat', 'manage'];
const result = { id: 1, agent_id: 2, name: 'Bills', thread_id: 9, status: 'succeeded', sample: 'Bills', answer: 'Would group by due date', missing_apps: ['gmail'], current: true, routine_ids: [7], finished_at: '2026-11-29T12:00:00Z' };
const mockApi = { botTest: jest.fn(), answerBotTest: jest.fn(), setupTeam: jest.fn(), listAgents: jest.fn(), listEngines: jest.fn(), listThreads: jest.fn(), createThread: jest.fn(), botTemplates: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/use-api', () => ({ useApi: () => mockApi }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ state: { status: 'paired', scopes: mockScopes, server: 'https://chief.noumenon-ai.com' } }) }));
const card = { kind: 'chat_card' as const, key: 'e1', cardId: 'a'.repeat(32), cardKind: 'bot_test_result', testId: 1, name: '' };

beforeEach(() => {
  jest.clearAllMocks(); mockScopes = ['chat', 'manage'];
  mockApi.botTest.mockResolvedValue(result);
  mockApi.answerBotTest.mockResolvedValue({ ...result, status: 'kept' });
  mockApi.setupTeam.mockResolvedValue({ enabled: true, team: { lead_agent_id: 1 }, lead_ready: { ok: true } });
  mockApi.listAgents.mockResolvedValue([{ id: 1, provider: 'claude' }]);
  mockApi.listEngines.mockResolvedValue([{ id: 'claude', available: true }]);
  mockApi.listThreads.mockResolvedValue([{ id: 4, agent_id: 1, session_state: 'active' }]);
});

test('chat-only sees result but cannot keep, change or delete', async () => {
  mockScopes = ['chat']; await render(<BotTestCard card={card} threadId={1} />);
  expect(await screen.findByText(result.answer)).toBeTruthy();
  for (const label of ['Keep it', 'Change something', 'Delete it']) expect(screen.getByRole('button', { name: label })).toBeDisabled();
  expect(mockApi.answerBotTest).not.toHaveBeenCalled();
});

test('manage can keep without activating a routine and sends same test correction', async () => {
  await render(<BotTestCard card={card} threadId={1} />);
  await screen.findByText(result.answer);
  await fireEvent.press(screen.getByRole('button', { name: 'Keep it' }));
  expect(mockApi.answerBotTest).toHaveBeenCalledWith(1, 'keep', {});
  expect(await screen.findByText(/Bot ready/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Delete it' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Change something' }));
  await fireEvent.changeText(screen.getByLabelText('What should change?'), 'Use dates');
  await fireEvent.press(screen.getByRole('button', { name: 'Send correction' }));
  expect(mockApi.answerBotTest).toHaveBeenLastCalledWith(1, 'change', { correction: 'Use dates' });
});

test('phone accepts an editable sample and starts exactly the offered test', async () => {
  mockApi.botTest.mockResolvedValue({ ...result, status: 'offered', thread_id: null });
  await render(<BotTestCard card={{ ...card, cardKind: 'bot_test' }} threadId={1} />);
  await screen.findByLabelText('Sample task');
  await fireEvent.changeText(screen.getByLabelText('Sample task'), 'My bills');
  await fireEvent.press(screen.getByRole('button', { name: 'Test run' }));
  expect(mockApi.answerBotTest).toHaveBeenCalledTimes(1);
  expect(mockApi.answerBotTest).toHaveBeenCalledWith(1, 'run', { sample: 'My bills' });
});

test('chooser opens the existing lead with unsent starter and no creation', async () => {
  await render(<BotCreationChooser onClose={() => undefined} />);
  const describe = await screen.findByRole('button', { name: 'Describe it' });
  await fireEvent.press(describe);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/thread/[id]', params: { id: '4', starter: expect.stringContaining('create a bot') } });
  expect(mockApi.createThread).not.toHaveBeenCalled();
});

test('no capable lead leaves the form available', async () => {
  mockApi.listEngines.mockResolvedValue([{ id: 'claude', available: false }]);
  await render(<BotCreationChooser onClose={() => undefined} />);
  expect(await screen.findByText(/Choose a Claude or Codex lead/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Describe it' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Fill in a form' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'new' } });
});

test('test and connect events survive replay and keep per-card answers', () => {
  const event = (seq: number, type: string, data: object) => ({ seq, type, data, thread_id: 1, turn_id: null } as ThreadEvent);
  const first = event(1, 'chat.card', { id: card.cardId, kind: 'bot_test', test_id: 1 });
  let state = applyEvent(emptyTranscript(), first);
  expect(applyEvent(state, first)).toBe(state);
  state = applyEvent(state, event(2, 'chat.card', { id: 'b'.repeat(32), kind: 'connect', name: 'Gmail' }));
  state = applyEvent(state, event(3, 'chat.card.answered', { id: 'b'.repeat(32), answer: 'Skipped Gmail' }));
  expect(state.items[0]).toMatchObject({ kind: 'chat_card', testId: 1 });
  expect(state.items[1]).toMatchObject({ answer: 'Skipped Gmail' });
});


test('phone connects in the owner browser without putting a device key in the URL', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await render(<BotTestCard card={{ ...card, cardKind: 'connect', testId: undefined, name: 'Gmail' }} threadId={12} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Connect in owner browser' }));
  expect(open).toHaveBeenCalledWith('https://chief.noumenon-ai.com/chat/?thread=12');
  open.mockRestore();
});
