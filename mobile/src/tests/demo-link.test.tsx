import { render } from '@testing-library/react-native';

import { PairingLinkHandler } from '@/components/pairing-link-handler';

const mockNavigate = jest.fn();
const mockExit = jest.fn();
let mockDemoOn = true;

jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }));
jest.mock('expo-linking', () => ({ useLinkingURL: () => 'suparagent://pair?server=https%3A%2F%2Fdots.example.com#code=ABCD-EFGH' }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ state: { status: 'unpaired' } }) }));
jest.mock('@/lib/demo-context', () => ({ useDemo: () => ({ on: mockDemoOn, exit: mockExit }) }));

describe('a pairing link opened during the demo', () => {
  it('ends the demo first, then fills in the pairing screen once the demo is gone', async () => {
    mockDemoOn = true;
    const view = await render(<PairingLinkHandler />);
    expect(mockExit).toHaveBeenCalledTimes(1);
    // Nothing is opened while sample content is still on screen.
    expect(mockNavigate).not.toHaveBeenCalled();

    mockDemoOn = false;
    await view.rerender(<PairingLinkHandler />);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/pair', params: { server: 'https://dots.example.com', code: 'ABCDEFGH' } });
    expect(mockExit).toHaveBeenCalledTimes(1);
  });
});
