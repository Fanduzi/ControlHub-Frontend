"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { apiClient } from "@/services/api-client";

export const PENDING_APPROVALS_QUERY_KEY = ["pending-approvals-summary"] as const;

export type PendingApprovalsSummary = {
  /** Pending SQL / operational changes awaiting approval (global for admin, own for non-admin). */
  pendingChanges: number;
  /** Pending data export tickets awaiting approval (global for admin, own pending for non-admin). */
  pendingDataExports: number;
  /** Ready-to-download data exports for the current operator (non-admin highlight). */
  readyDataExports: number;
  /** Pending query access / export exception requests (global for admin, own for non-admin). */
  pendingQueryAccess: number;
  /** Total actionable count for the notification bell badge. */
  totalActionable: number;
  /** True while loading initial counts. */
  loading: boolean;
  /** Role view driving the counts. */
  isAdmin: boolean;
};

const EMPTY_SUMMARY: PendingApprovalsSummary = {
  pendingChanges: 0,
  pendingDataExports: 0,
  readyDataExports: 0,
  pendingQueryAccess: 0,
  totalActionable: 0,
  loading: false,
  isAdmin: false,
};

const PendingApprovalsContext = createContext<PendingApprovalsSummary | null>(
  null,
);

type PagedListItemShape = {
  requesterUserId?: number;
  requesterId?: number;
  requesterEmail?: string | null;
  status?: string;
};

type PagedListShape = {
  items?: PagedListItemShape[];
  pagination?: {
    totalItems?: number;
    totalPages?: number;
    hasNextPage?: boolean;
  };
  pageInfo?: {
    totalItems?: number;
    totalPages?: number;
    hasNextPage?: boolean;
  };
};

const MAX_NON_ADMIN_CHANGE_PAGES = 5;

function readTotalCount(payload: PagedListShape | null | undefined): number {
  if (!payload || typeof payload !== "object") return 0;
  const fromPagination = payload.pagination?.totalItems;
  if (typeof fromPagination === "number" && Number.isFinite(fromPagination)) {
    return Math.max(0, fromPagination);
  }
  const fromPageInfo = payload.pageInfo?.totalItems;
  if (typeof fromPageInfo === "number" && Number.isFinite(fromPageInfo)) {
    return Math.max(0, fromPageInfo);
  }
  return Array.isArray(payload.items) ? payload.items.length : 0;
}

function hasMorePages(payload: PagedListShape | null | undefined, page: number): boolean {
  if (!payload || typeof payload !== "object") return false;
  if (typeof payload.pagination?.hasNextPage === "boolean") {
    return payload.pagination.hasNextPage;
  }
  if (typeof payload.pageInfo?.hasNextPage === "boolean") {
    return payload.pageInfo.hasNextPage;
  }
  const totalPages = payload.pagination?.totalPages ?? payload.pageInfo?.totalPages;
  if (typeof totalPages === "number" && Number.isFinite(totalPages)) {
    return page < totalPages;
  }
  return false;
}

function isOwnedByCurrentUser(
  item: PagedListItemShape,
  userId: number | undefined,
  userEmail: string | undefined,
): boolean {
  const itemRequesterId = item.requesterUserId ?? item.requesterId;
  if (userId !== undefined && itemRequesterId === userId) {
    return true;
  }
  if (
    userEmail &&
    typeof item.requesterEmail === "string" &&
    item.requesterEmail.trim().toLowerCase() === userEmail
  ) {
    return true;
  }
  return false;
}

async function countMyPendingChanges(
  userId: number | undefined,
  userEmail: string | undefined,
  signal?: AbortSignal,
): Promise<number> {
  const firstPage = await apiClient<PagedListShape>(
    "/changes?status=pending_approval&page=1&pageSize=100",
    { signal },
  ).catch(() => null);
  if (!firstPage) return 0;
  if (userId === undefined && !userEmail) {
    return readTotalCount(firstPage);
  }

  let matched = (Array.isArray(firstPage.items) ? firstPage.items : []).filter(
    (item) => isOwnedByCurrentUser(item, userId, userEmail),
  ).length;

  let currentPage = 1;
  let lastPayload: PagedListShape | null = firstPage;
  while (
    currentPage < MAX_NON_ADMIN_CHANGE_PAGES &&
    hasMorePages(lastPayload, currentPage)
  ) {
    currentPage += 1;
    lastPayload = await apiClient<PagedListShape>(
      `/changes?status=pending_approval&page=${currentPage}&pageSize=100`,
      { signal },
    ).catch(() => null);
    if (!lastPayload || !Array.isArray(lastPayload.items)) break;
    matched += lastPayload.items.filter((item) =>
      isOwnedByCurrentUser(item, userId, userEmail),
    ).length;
  }

  return matched;
}

export function PendingApprovalsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const session = useOperatorSession();
  const isAdmin = session.identity?.role === "admin";
  const userId = session.identity?.userId;
  const userEmail = session.identity?.email?.trim().toLowerCase();
  const enabled =
    session.provided &&
    !session.loading &&
    session.identity !== null &&
    !session.mfaEnrollmentRequired;

  const query = useQuery({
    queryKey: [
      ...PENDING_APPROVALS_QUERY_KEY,
      isAdmin ? "admin" : "operator",
      userId ?? userEmail ?? "anon",
    ],
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      if (isAdmin) {
        const [changesRes, exportsRes, accessRes] = await Promise.all([
          apiClient<PagedListShape>(
            "/changes?status=pending_approval&page=1&pageSize=1",
            { signal },
          ).catch(() => null),
          apiClient<PagedListShape>(
            "/data-exports?status=pending_approval&page=1&pageSize=1",
            { signal },
          ).catch(() => null),
          apiClient<PagedListShape>(
            "/query-access-requests?scope=all&status=pending",
            { signal },
          ).catch(() => null),
        ]);
        const pendingChanges = readTotalCount(changesRes);
        const pendingDataExports = readTotalCount(exportsRes);
        const pendingQueryAccess = readTotalCount(accessRes);
        return {
          pendingChanges,
          pendingDataExports,
          readyDataExports: 0,
          pendingQueryAccess,
          totalActionable:
            pendingChanges + pendingDataExports + pendingQueryAccess,
        };
      }

      const [pendingChanges, pendingExportsRes, readyExportsRes, accessRes] =
        await Promise.all([
          countMyPendingChanges(userId, userEmail, signal),
          apiClient<PagedListShape>(
            "/data-exports?mine=true&status=pending_approval&page=1&pageSize=1",
            { signal },
          ).catch(() => null),
          apiClient<PagedListShape>(
            "/data-exports?mine=true&status=ready&page=1&pageSize=1",
            { signal },
          ).catch(() => null),
          apiClient<PagedListShape>(
            "/query-access-requests?scope=mine&status=pending",
            { signal },
          ).catch(() => null),
        ]);

      const pendingDataExports = readTotalCount(pendingExportsRes);
      const readyDataExports = readTotalCount(readyExportsRes);
      const pendingQueryAccess = readTotalCount(accessRes);

      return {
        pendingChanges,
        pendingDataExports,
        readyDataExports,
        pendingQueryAccess,
        totalActionable:
          pendingChanges +
          pendingDataExports +
          readyDataExports +
          pendingQueryAccess,
      };
    },
  });

  const value = useMemo<PendingApprovalsSummary>(() => {
    if (!enabled) {
      return { ...EMPTY_SUMMARY, isAdmin };
    }
    const data = query.data;
    return {
      pendingChanges: data?.pendingChanges ?? 0,
      pendingDataExports: data?.pendingDataExports ?? 0,
      readyDataExports: data?.readyDataExports ?? 0,
      pendingQueryAccess: data?.pendingQueryAccess ?? 0,
      totalActionable: data?.totalActionable ?? 0,
      loading: query.isPending,
      isAdmin,
    };
  }, [enabled, isAdmin, query.data, query.isPending]);

  return (
    <PendingApprovalsContext.Provider value={value}>
      {children}
    </PendingApprovalsContext.Provider>
  );
}

export function useOptionalPendingApprovals(): PendingApprovalsSummary | null {
  return useContext(PendingApprovalsContext);
}

export function usePendingApprovals(): PendingApprovalsSummary {
  return useContext(PendingApprovalsContext) ?? EMPTY_SUMMARY;
}

/**
 * Safely invalidates the pending approvals badge summary whenever a change,
 * data export, or query access request mutates (no-op outside QueryClientProvider).
 */
export function useInvalidatePendingApprovals(): () => void {
  const queryClient = useContext(QueryClientContext);
  return useCallback(() => {
    if (queryClient) {
      void queryClient.invalidateQueries({
        queryKey: PENDING_APPROVALS_QUERY_KEY,
      });
    }
  }, [queryClient]);
}
