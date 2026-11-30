import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { AwaySummary } from '@/components/away-summary';
import { attentionMessages } from '@/lib/attention-messages';
const mockApi = { recordActivity: jest.fn(), awaySummary: jest.fn(), dismissAway: jest.fn(), attentionEvents: jest.fn() };
const mockPush = jest.fn();
jest.mock('@/lib/use-api', () => ({ useApi: () => mockApi }));
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { useRouter: () => ({ push: mockPush }), useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]) };
});
const summary = { items: [{ key:'job:1', kind:'job_plan', status:'waiting_for_approval', bot:'Writer', title:null, at:'2026-11-29T12:00:00Z', needs_owner:true, thread_id:3 }], total:51, more:1, counts:{ job_plan:51 }, since:'2026-11-29T10:00:00Z', until:'2026-11-29T12:00:00Z' };
beforeEach(() => { jest.clearAllMocks(); AppState.currentState = 'active'; mockApi.recordActivity.mockResolvedValue(undefined); mockApi.awaySummary.mockResolvedValue(summary); mockApi.dismissAway.mockResolvedValue(undefined); mockApi.attentionEvents.mockResolvedValue(summary); });
it('shows the scoped away summary and opens the exact conversation', async () => {
  await render(<AwaySummary />);
  await fireEvent.press(await screen.findByText(/Needs you.*Writer/));
  expect(mockPush).toHaveBeenCalledWith({ pathname:'/thread/[id]', params:{id:'3'} });
  await fireEvent.press(screen.getByText('and 1 more'));
  expect(mockPush).toHaveBeenCalledWith('/notifications');
  expect(mockApi.recordActivity).toHaveBeenCalledTimes(1);
});
it('dismisses the panel and hides the empty case', async () => {
  await render(<AwaySummary />);
  await fireEvent.press(await screen.findByText('Dismiss summary'));
  await waitFor(() => expect(screen.queryByText(/While you were away/)).toBeNull());
  expect(mockApi.dismissAway).toHaveBeenCalledTimes(1);
});
it('recovers from a load error and keeps history paginated', async () => {
  mockApi.awaySummary.mockRejectedValueOnce(new Error('offline'));
  await render(<AwaySummary history />);
  await fireEvent.press(await screen.findByText(attentionMessages['away.error']));
  await screen.findByText(/Needs you.*Writer/);
  await fireEvent.press(screen.getByText('Next'));
  await waitFor(() => expect(mockApi.attentionEvents).toHaveBeenLastCalledWith(summary.since, summary.until, 50));
});
it('does not record background activity', async () => {
  AppState.currentState = 'background';
  await render(<AwaySummary />);
  expect(mockApi.recordActivity).not.toHaveBeenCalled();
});
