import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { JobCards } from '@/components/job-cards';
const mockApi = { listJobs: jest.fn(), answerJob: jest.fn() };
jest.mock('@/lib/use-api', () => ({ useApi: () => mockApi }));
const job = { id: 1, thread_id: 3, status: 'waiting_for_approval', goal: 'Update files', plan: 'Read and update report', summary: null };
beforeEach(() => { jest.clearAllMocks(); mockApi.listJobs.mockResolvedValue([job]); });
it('shows a plan and lets a chat device approve it without result mutations', async () => {
  mockApi.answerJob.mockResolvedValue({ ...job, status: 'running' });
  await render(<JobCards threadId={3} />);
  await fireEvent.press(await screen.findByText('Approve'));
  await waitFor(() => expect(mockApi.answerJob).toHaveBeenCalledWith(1, 'approve', ''));
  expect(screen.queryByText('Undo all')).toBeNull();
  expect(screen.queryByText('Accept')).toBeNull();
});
it('submits a correction for another planning turn', async () => {
  mockApi.answerJob.mockResolvedValue({ ...job, status: 'planning' });
  await render(<JobCards threadId={3} />);
  await fireEvent.press(await screen.findByText('Change'));
  await fireEvent.changeText(screen.getByLabelText('Correction to the plan'), 'Include tests');
  await fireEvent.press(screen.getByText('Send correction and re-plan'));
  await waitFor(() => expect(mockApi.answerJob).toHaveBeenCalledWith(1, 'change', 'Include tests'));
});
