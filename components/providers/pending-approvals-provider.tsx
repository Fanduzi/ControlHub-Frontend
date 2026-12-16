"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { apiClient } from "@/services/api-client";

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

type PagedListShape = {
  items?: Array<{
    requesterId?: number;
    requesterEmail?: string | null;
    status?: string;
  }>;
  pagination?: { totalItems?: number };
  pageInfo?: { totalItems?: number };
};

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
      "pending-approvals-summary",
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

      const [changesRes, exportsRes, accessRes] = await Promise.all([
        apiClient<PagedListShape>(
          "/changes?status=pending_approval&page=1&pageSize=50",
          { signal },
        ).catch(() => null),
        apiClient<PagedListShape>(
          "/data-exports?mine=true&page=1&pageSize=50",
          { signal },
        ).catch(() => null),
        apiClient<PagedListShape>(
          "/query-access-requests?scope=mine&status=pending",
          { signal },
        ).catch(() => null),
      ]);

      const changeItems = Array.isArray(changesRes?.items)
        ? changesRes.items
        : [];
      const pendingChanges =
        userId !== undefined || userEmail
          ? changeItems.filter((item) => {
              if (userId !== undefined && item.requesterId === userId) {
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
            }).length
          : readTotalCount(changesRes);

      const exportItems = Array.isArray(exportsRes?.items)
        ? exportsRes.items
        : [];
      const pendingDataExports = exportItems.filter(
        (item) => item.status === "pending_approval",
      ).length;
      const readyDataExports = exportItems.filter(
        (item) => item.status === "ready",
      ).length;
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
