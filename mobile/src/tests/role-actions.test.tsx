import { fireEvent, render, screen } from '@testing-library/react-native';
import Roles from '../app/roles';
import { ApiError } from '../lib/api';

let mockScopes = ['chat', 'manage'];
const mockApi = { listRoles: jest.fn(), roleItems: jest.fn(), runRole: jest.fn() };
jest.mock('@/lib/use-api', () => ({ useApi: () => mockApi }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ state: { status: 'paired', scopes: mockScopes } }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useRouter: () => ({ push: jest.fn() }), useLocalSearchParams: () => ({}), useFocusEffect: (callback: () => void) => useEffect(callback, [callback]) };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockScopes = ['chat', 'manage'];
  mockApi.runRole.mockResolvedValue({ id: 1, state: 'queued' });
});
function job(status: string) {
  mockApi.listRoles.mockResolvedValue([{ agent_id: 7, agent_name: 'Builder', status, config: {title: 'Build', duties: []}, next_checkin: null, open_count: 0, waiting_count: 0 }]);
}

test.each(['on', 'paused'])('owner can request both runs while %s and sees a duplicate refusal', async status => {
  job(status);
  await render(<Roles />);
  for (const [label, kind] of [['Check in now', 'check-in'], ['Report now', 'report']]) {
    await fireEvent.press(await screen.findByText(label));
    expect(mockApi.runRole).toHaveBeenLastCalledWith(7, kind);
    expect(await screen.findByText(/Run queued/)).toBeTruthy();
  }
  mockApi.runRole.mockRejectedValueOnce(new ApiError(409, null, 'This job already has a run in progress. Wait for it to finish.'));
  await fireEvent.press(screen.getByText('Report now'));
  expect(await screen.findByText(/already has a run/)).toBeTruthy();
});

test('Off explains why both run controls are disabled', async () => {
  job('off');
  await render(<Roles />);
  expect(await screen.findByText('This job is Off. Turn it on before running it.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Check in now'));
  await fireEvent.press(screen.getByText('Report now'));
  expect(mockApi.runRole).not.toHaveBeenCalled();
});

test.each([['chat'], ['chat', 'files']])('scope %s cannot request a run', async (...scopes) => {
  mockScopes = scopes;
  job('on');
  await render(<Roles />);
  await screen.findByText('Builder · Build');
  expect(screen.queryByText('Check in now')).toBeNull();
  expect(screen.queryByText('Report now')).toBeNull();
});
