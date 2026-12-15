import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { WithdrawalPage } from '../WithdrawalPage';
import type { Operator } from '@/types/operator';
import type { UserPosition } from '@/types/position';

const mockUseWallet = vi.fn();
vi.mock('@/hooks/use-wallet', () => ({
  useWallet: () => mockUseWallet(),
}));

const mockUseOperators = vi.fn();
vi.mock('@/hooks/use-operators', () => ({
  useOperators: () => mockUseOperators(),
}));

const mockUsePositions = vi.fn();
vi.mock('@/hooks/use-positions', () => ({
  usePositions: () => mockUsePositions(),
}));

vi.mock('@/components/staking', () => ({
  OperatorSummary: ({ operator }: { operator: Operator }) => (
    <div data-testid="operator-summary">{operator.name}</div>
  ),
  WithdrawalForm: ({ position }: { position: UserPosition }) => (
    <div data-testid="withdrawal-form">
      position:{position.operatorId}:{position.positionValue}
    </div>
  ),
}));

vi.mock('@/components/transaction', () => ({
  TransactionSuccess: ({ title }: { title: string }) => (
    <div data-testid="transaction-success">{title}</div>
  ),
}));

const makeOperator = (id: string): Operator => ({
  id,
  name: `Operator ${id}`,
  domainId: '0',
  domainName: 'Auto EVM',
  ownerAccount: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
  nominationTax: 5,
  minimumNominatorStake: '100',
  totalStaked: '1000',
  status: 'active',
});

const makePosition = (operatorId: string, value: number): UserPosition => ({
  operatorId,
  operatorName: `Operator ${operatorId}`,
  positionValue: value,
  storageFeeDeposit: 1,
  status: 'active',
  pendingDeposit: null,
  pendingWithdrawals: [],
  lastUpdated: new Date('2026-12-15T00:00:00Z'),
});

const renderAtRoute = (initialEntry: string) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/withdraw/:operatorId" element={<WithdrawalPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('WithdrawalPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseOperators.mockReturnValue({
      allOperators: [makeOperator('1'), makeOperator('2')],
      loading: false,
    });
  });

  it('clears position when switching to an account without a position for the operator', async () => {
    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });
    mockUsePositions.mockReturnValue({
      positions: [makePosition('1', 250)],
      loading: false,
    });

    const { rerender } = renderAtRoute('/withdraw/1');

    await waitFor(() => {
      expect(screen.getByTestId('withdrawal-form').textContent).toBe('position:1:250');
    });

    // Switch to account-B which has no positions
    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-B' },
    });
    mockUsePositions.mockReturnValue({
      positions: [],
      loading: false,
    });

    rerender(
      <MemoryRouter initialEntries={['/withdraw/1']}>
        <Routes>
          <Route path="/withdraw/:operatorId" element={<WithdrawalPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Position not found/i)).toBeTruthy();
    });
    expect(screen.queryByTestId('withdrawal-form')).toBeNull();
  });

  it('clears position when the wallet disconnects', async () => {
    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });
    mockUsePositions.mockReturnValue({
      positions: [makePosition('1', 250)],
      loading: false,
    });

    const { rerender } = renderAtRoute('/withdraw/1');

    await waitFor(() => {
      expect(screen.getByTestId('withdrawal-form').textContent).toBe('position:1:250');
    });

    mockUseWallet.mockReturnValue({
      isConnected: false,
      selectedAccount: null,
    });
    mockUsePositions.mockReturnValue({
      positions: [],
      loading: false,
    });

    rerender(
      <MemoryRouter initialEntries={['/withdraw/1']}>
        <Routes>
          <Route path="/withdraw/:operatorId" element={<WithdrawalPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Position not found/i)).toBeTruthy();
    });
  });

  it('clears position when navigating to a different operator without a position', async () => {
    const NavHelper = () => {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/withdraw/2')}>
          Switch Operator
        </button>
      );
    };

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });
    mockUsePositions.mockReturnValue({
      positions: [makePosition('1', 250)],
      loading: false,
    });

    render(
      <MemoryRouter initialEntries={['/withdraw/1']}>
        <NavHelper />
        <Routes>
          <Route path="/withdraw/:operatorId" element={<WithdrawalPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('withdrawal-form').textContent).toBe('position:1:250');
    });

    // Navigate in-place from operator '1' to operator '2' (no position for operator 2)
    fireEvent.click(screen.getByText('Switch Operator'));

    await waitFor(() => {
      expect(screen.getByText(/Position not found/i)).toBeTruthy();
    });
    expect(screen.queryByTestId('withdrawal-form')).toBeNull();
  });

  it('keeps the open withdrawal form intact when a positions refresh omits the operator', async () => {
    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });
    mockUsePositions.mockReturnValue({
      positions: [makePosition('1', 250)],
      loading: false,
    });

    const { rerender } = renderAtRoute('/withdraw/1');

    await waitFor(() => {
      expect(screen.getByTestId('withdrawal-form').textContent).toBe('position:1:250');
    });

    // Simulate a partial/failed refresh where getAllPositions omits operator '1'
    // while the same account and operator remain active
    mockUsePositions.mockReturnValue({
      positions: [makePosition('2', 100)],
      loading: false,
    });

    rerender(
      <MemoryRouter initialEntries={['/withdraw/1']}>
        <Routes>
          <Route path="/withdraw/:operatorId" element={<WithdrawalPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('withdrawal-form').textContent).toBe('position:1:250');
    expect(screen.queryByText(/Position not found/i)).toBeNull();
  });
});
