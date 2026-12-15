import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useBalance } from '../use-balance';
import type { WalletBalance } from '@/services/balance-service';

const mockUseWallet = vi.fn();
vi.mock('../use-wallet', () => ({
  useWallet: () => mockUseWallet(),
}));

const mockFetchWalletBalance = vi.fn();
vi.mock('@/services/balance-service', () => ({
  fetchWalletBalance: (address: string) => mockFetchWalletBalance(address),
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

const makeBalance = (free: number): WalletBalance => ({
  free: String(free),
  reserved: '0',
  total: String(free),
});

describe('useBalance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ignores late responses from a previous account after switching accounts', async () => {
    const deferredA = createDeferred<WalletBalance>();
    const deferredB = createDeferred<WalletBalance>();

    mockFetchWalletBalance.mockImplementation((address: string) => {
      if (address === 'account-A') return deferredA.promise;
      if (address === 'account-B') return deferredB.promise;
      return Promise.resolve(makeBalance(0));
    });

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result, rerender } = renderHook(() => useBalance());

    await waitFor(() => {
      expect(mockFetchWalletBalance).toHaveBeenCalledWith('account-A');
    });

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-B' },
    });
    rerender();

    await waitFor(() => {
      expect(mockFetchWalletBalance).toHaveBeenCalledWith('account-B');
    });

    const balanceB = makeBalance(500);
    await act(async () => {
      deferredB.resolve(balanceB);
      await deferredB.promise;
    });

    expect(result.current.balance).toEqual(balanceB);
    expect(result.current.loading).toBe(false);

    // Account A resolves late; must not overwrite Account B's balance
    await act(async () => {
      deferredA.resolve(makeBalance(100));
      await deferredA.promise;
    });

    expect(result.current.balance).toEqual(balanceB);
    expect(result.current.loading).toBe(false);
  });

  it('does not repopulate balance if an in-flight fetch resolves after disconnect', async () => {
    const deferredA = createDeferred<WalletBalance>();
    mockFetchWalletBalance.mockReturnValue(deferredA.promise);

    mockUseWallet.mockReturnValue({
      isConnected: true,
      selectedAccount: { address: 'account-A' },
    });

    const { result, rerender } = renderHook(() => useBalance());

    await waitFor(() => {
      expect(mockFetchWalletBalance).toHaveBeenCalledWith('account-A');
    });

    mockUseWallet.mockReturnValue({
      isConnected: false,
      selectedAccount: null,
    });
    rerender();

    expect(result.current.balance).toBeNull();

    await act(async () => {
      deferredA.resolve(makeBalance(100));
      await deferredA.promise;
    });

    expect(result.current.balance).toBeNull();
    expect(result.current.loading).toBe(false);
  });
});
