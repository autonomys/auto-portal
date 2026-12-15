import { useState, useEffect, useCallback, useRef } from 'react';
import { useWallet } from './use-wallet';
import { positionService } from '@/services/position-service';
import type { UserPosition, PortfolioSummary } from '@/types/position';
import { config } from '@/config';

interface UsePositionsOptions {
  refreshInterval?: number; // Auto-refresh interval in ms. 0 = disabled, default 30000 (30s)
  networkId?: string; // Default from config (mainnet)
}

interface UsePositionsReturn {
  // State
  positions: UserPosition[];
  portfolioSummary: PortfolioSummary | null;
  loading: boolean;
  error: string | null;
  lastUpdated: Date | null;

  // Computed
  hasPositions: boolean;
  totalValue: number;
  activePositionsCount: number;

  // Actions
  refetch: () => Promise<void>;
  clearError: () => void;
}

export const usePositions = (options: UsePositionsOptions = {}): UsePositionsReturn => {
  const {
    refreshInterval = 30000, // 30 seconds - set to 0 to disable auto-refresh
    networkId = config.network.defaultNetworkId,
  } = options;

  const { isConnected, selectedAccount } = useWallet();
  const accountAddress = isConnected ? (selectedAccount?.address ?? null) : null;
  const activeKey = accountAddress ? `${networkId}:${accountAddress}` : null;

  // State
  const [positions, setPositions] = useState<UserPosition[]>([]);
  const [portfolioSummary, setPortfolioSummary] = useState<PortfolioSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const requestIdRef = useRef(0);
  const inflightKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      inflightKeyRef.current = null;
    };
  }, []);

  // Invalidate in-flight fetches and clear stale data on disconnect, account switch, or network change
  useEffect(() => {
    requestIdRef.current += 1;
    inflightKeyRef.current = null;
    setPositions([]);
    setPortfolioSummary(null);
    setLastUpdated(null);
    setError(null);
    setLoading(false);
  }, [activeKey]);

  // Fetch positions function
  const fetchPositions = useCallback(async () => {
    if (!accountAddress || !activeKey || inflightKeyRef.current === activeKey) {
      return;
    }

    const requestId = ++requestIdRef.current;
    inflightKeyRef.current = activeKey;
    setLoading(true);
    setError(null);

    try {
      const service = await positionService(networkId);
      const nextPositions = await service.getAllPositions(accountAddress);

      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      const summary = service.calculatePortfolioSummary(nextPositions);

      setPositions(nextPositions);
      setPortfolioSummary(summary);
      setLastUpdated(new Date());
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch positions';
      setError(errorMessage);
      console.error('Position fetch error:', err);
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        inflightKeyRef.current = null;
        setLoading(false);
      }
    }
  }, [accountAddress, activeKey, networkId]);

  // Fetch on mount and account change
  useEffect(() => {
    fetchPositions();
  }, [fetchPositions]);

  // Auto-refresh interval
  useEffect(() => {
    if (!refreshInterval || refreshInterval <= 0 || !activeKey) {
      return;
    }

    const interval = setInterval(() => {
      fetchPositions();
    }, refreshInterval);

    return () => clearInterval(interval);
  }, [refreshInterval, activeKey, fetchPositions]);

  // Clear error function
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Computed values
  const hasPositions = positions.length > 0;
  const totalValue = portfolioSummary?.totalValue || 0;
  const activePositionsCount = portfolioSummary?.activePositions || 0;

  return {
    // State
    positions,
    portfolioSummary,
    loading,
    error,
    lastUpdated,

    // Computed
    hasPositions,
    totalValue,
    activePositionsCount,

    // Actions
    refetch: fetchPositions,
    clearError,
  };
};

/**
 * Hook for accessing a specific operator position
 */
export const useOperatorPosition = (operatorId: string, options: UsePositionsOptions = {}) => {
  const { networkId = config.network.defaultNetworkId } = options;
  const { isConnected, selectedAccount } = useWallet();
  const accountAddress = isConnected ? (selectedAccount?.address ?? null) : null;

  const [position, setPosition] = useState<UserPosition | null>(null);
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
    setPosition(null);
    setError(null);
    setLoading(false);
  }, [accountAddress, operatorId, networkId]);

  const fetchPosition = useCallback(async () => {
    if (!operatorId || !accountAddress) {
      requestIdRef.current += 1;
      setPosition(null);
      setError(null);
      setLoading(false);
      return;
    }

    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const service = await positionService(networkId);
      const result = await service.getPositionByOperator(accountAddress, operatorId);

      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      setPosition(result);
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch position';
      setError(errorMessage);
      console.error('Single position fetch error:', err);
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [accountAddress, operatorId, networkId]);

  useEffect(() => {
    fetchPosition();
  }, [fetchPosition]);

  return {
    position,
    loading,
    error,
    refetch: fetchPosition,
    hasPosition: !!position,
  };
};
