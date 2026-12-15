import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { usePositions, useOperatorPosition } from '../use-positions';
import type { UserPosition, PortfolioSummary } from '@/types/position';

const mockUseWallet = vi.fn();
vi.mock('../use-wallet', () => ({
  useWallet: () => mockUseWallet(),
}));

const mockGetAllPositions = vi.fn();
const mockGetPositionByOperator = vi.fn();
const mockCalculatePortfolioSummary = vi.fn();

vi.mock('@/services/position-service', () => ({
  positionService: vi.fn(async () => ({
    getAllPositions: mockGetAllPositions,
    getPositionByOperator: mockGetPositionByOperator,
    calculatePortfolioSummary: mockCalculatePortfolioSummary,
  })),
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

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

const makeSummary = (positions: UserPosition[]): PortfolioSummary => ({
  totalValue: positions.reduce((sum, pos) => sum + pos.positionValue, 0),
  activePositions: positions.length,
  totalEarned: 0,
  pendingDeposits: 0,
  pendingWithdrawals: 0,
  totalStorageFee: positions.reduce((sum, pos) => sum + pos.storageFeeDeposit, 0),
});

describe('usePositions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCalculatePortfolioSummary.mockImplementation((positions: UserPosition[]) =>
      makeSummary(positions),
    );
  });

  it('fetches the new account and ignores stale responses when switching accounts mid-flight', async () => {
    const deferredA = createDeferred<UserPosition[]>();
    const deferredB = createDeferred<UserPosition[]>();

    mockGetAllPositions.mockImplementation((address: string) => {
      if (address === 'account-A') return deferredA.promise;
      if (address === 'account-B') return deferredB.promise;
      return Promise.resolve([]);
    });

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result, rerender } = renderHook(() => usePositions({ refreshInterval: 0 }));

    await waitFor(() => {
      expect(mockGetAllPositions).toHaveBeenCalledWith('account-A');
    });

    // Switch to account-B while account-A's fetch is still pending
    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-B' },
    });
    rerender();

    await waitFor(() => {
      expect(mockGetAllPositions).toHaveBeenCalledWith('account-B');
    });

    const positionsB = [makePosition('2', 200)];
    await act(async () => {
      deferredB.resolve(positionsB);
      await deferredB.promise;
    });

    expect(result.current.positions).toEqual(positionsB);
    expect(result.current.totalValue).toBe(200);
    expect(result.current.loading).toBe(false);

    // Account A resolves late; must not overwrite Account B's positions
    const positionsA = [makePosition('1', 100)];
    await act(async () => {
      deferredA.resolve(positionsA);
      await deferredA.promise;
    });

    expect(result.current.positions).toEqual(positionsB);
    expect(result.current.totalValue).toBe(200);
    expect(result.current.loading).toBe(false);
  });

  it('does not repopulate positions if an in-flight fetch resolves after disconnect', async () => {
    const deferredA = createDeferred<UserPosition[]>();
    mockGetAllPositions.mockReturnValue(deferredA.promise);

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result, rerender } = renderHook(() => usePositions({ refreshInterval: 0 }));

    await waitFor(() => {
      expect(mockGetAllPositions).toHaveBeenCalledWith('account-A');
    });

    // Disconnect while request is in-flight
    mockUseWallet.mockReturnValue({
      isConnected: false,
      selectedAccount: null,
    });
    rerender();

    expect(result.current.positions).toEqual([]);
    expect(result.current.portfolioSummary).toBeNull();

    await act(async () => {
      deferredA.resolve([makePosition('1', 100)]);
      await deferredA.promise;
    });

    expect(result.current.positions).toEqual([]);
    expect(result.current.portfolioSummary).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('deduplicates concurrent fetches for the same account and network', async () => {
    const deferredA = createDeferred<UserPosition[]>();
    mockGetAllPositions.mockReturnValue(deferredA.promise);

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result } = renderHook(() => usePositions({ refreshInterval: 0 }));

    await waitFor(() => {
      expect(mockGetAllPositions).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await result.current.refetch();
    });

    expect(mockGetAllPositions).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferredA.resolve([makePosition('1', 50)]);
      await deferredA.promise;
    });

    expect(result.current.positions).toHaveLength(1);
    expect(result.current.loading).toBe(false);
  });
});

describe('useOperatorPosition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('clears stale position and ignores late responses when switching accounts', async () => {
    const deferredA = createDeferred<UserPosition | null>();
    const deferredB = createDeferred<UserPosition | null>();

    mockGetPositionByOperator.mockImplementation((address: string) => {
      if (address === 'account-A') return deferredA.promise;
      if (address === 'account-B') return deferredB.promise;
      return Promise.resolve(null);
    });

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result, rerender } = renderHook(() => useOperatorPosition('1'));

    await waitFor(() => {
      expect(mockGetPositionByOperator).toHaveBeenCalledWith('account-A', '1');
    });

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-B' },
    });
    rerender();

    await waitFor(() => {
      expect(mockGetPositionByOperator).toHaveBeenCalledWith('account-B', '1');
    });

    const posB = makePosition('1', 300);
    await act(async () => {
      deferredB.resolve(posB);
      await deferredB.promise;
    });
    expect(result.current.position).toEqual(posB);

    // Late Account A resolution must be ignored
    await act(async () => {
      deferredA.resolve(makePosition('1', 100));
      await deferredA.promise;
    });
    expect(result.current.position).toEqual(posB);
  });

  it('does not repopulate position if an in-flight fetch resolves after disconnect', async () => {
    const deferredA = createDeferred<UserPosition | null>();
    mockGetPositionByOperator.mockReturnValue(deferredA.promise);

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result, rerender } = renderHook(() => useOperatorPosition('1'));

    await waitFor(() => {
      expect(mockGetPositionByOperator).toHaveBeenCalledWith('account-A', '1');
    });

    mockUseWallet.mockReturnValue({
      isConnected: false,
      selectedAccount: null,
    });
    rerender();

    await act(async () => {
      deferredA.resolve(makePosition('1', 100));
      await deferredA.promise;
    });

    expect(result.current.position).toBeNull();
    expect(result.current.loading).toBe(false);
  });
});
