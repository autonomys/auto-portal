import { useState, useEffect, useCallback, useRef } from 'react';
import { useWallet } from './use-wallet';
import { fetchWalletBalance, type WalletBalance } from '@/services/balance-service';

export const useBalance = () => {
  const { isConnected, selectedAccount } = useWallet();
  const accountAddress = isConnected ? (selectedAccount?.address ?? null) : null;
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    requestIdRef.current += 1;
    setBalance(null);
    setError(null);
    setLoading(false);
  }, [accountAddress]);

  const fetchBalance = useCallback(async () => {
    if (!accountAddress) {
      requestIdRef.current += 1;
      setBalance(null);
      setError(null);
      setLoading(false);
      return;
    }

    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const balanceData = await fetchWalletBalance(accountAddress);
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      setBalance(balanceData);
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch balance';
      setError(errorMessage);
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [accountAddress]);

  // Fetch on mount and account change
  useEffect(() => {
    fetchBalance();
  }, [fetchBalance]);

  return { balance, loading, error, refetch: fetchBalance };
};
