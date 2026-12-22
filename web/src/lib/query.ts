import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError, type Params } from './api';
import type { Lookup, Meta, Page, Row } from './types';

export function useGet<T = any>(path: string | null, params?: Params) {
  return useQuery<T>({
    queryKey: [path, params ?? {}],
    queryFn: () => api<T>(path!, { params }),
    enabled: path !== null,
    placeholderData: keepPreviousData,
  });
}

export const useList = <T = Row>(path: string | null, params?: Params) => useGet<Page<T>>(path, params);

export const useMeta = () => useQuery({ queryKey: ['/meta'], queryFn: () => api<Meta>('/meta'), staleTime: 5 * 60_000 });

export function useLookup<T = Lookup>(kind: string, accountId?: number | string | null, enabled = true) {
  return useQuery({
    queryKey: ['/lookups', kind, accountId ?? null],
    queryFn: () => api<T[]>(`/lookups/${kind}`, { params: { account_id: accountId } }),
    enabled,
  });
}

/**
 * A write followed by a refresh of everything on screen. The data set is small, so a broad
 * invalidation is cheap and never leaves stale numbers on dashboards or badges.
 */
export function useAction<V = void, R = unknown>(
  fn: (variables: V) => Promise<R>,
  options: { success?: string | ((result: R) => string); onSuccess?: (result: R, variables: V) => void; silent?: boolean } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries();
      if (options.success) toast.success(typeof options.success === 'function' ? options.success(result) : options.success);
      options.onSuccess?.(result, variables);
    },
    onError: (error) => {
      // Field errors are shown inline by forms; everything else gets a toast.
      if (options.silent && error instanceof ApiError && error.status === 400) return;
      toast.error(error.message);
    },
  });
}
