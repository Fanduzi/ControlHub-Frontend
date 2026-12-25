import type {
  QueryAccessRequest,
  QueryAccessRequestEffectiveStatus,
} from "@/types/query-access-request";

export type ApprovalTab = "queue" | "mine" | "approvable" | "workflows";
export type QueueFilter = "pending" | "active" | "all";
export type DecisionMode = "approve" | "reject" | "revoke";

export type ActiveDecision = {
  readonly mode: DecisionMode;
  readonly request: QueryAccessRequest;
};

export const SELECT_CLASSNAME =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none transition-[color,background-color,border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

export const STATUS_BADGE_CLASSES: Record<QueryAccessRequestEffectiveStatus, string> = {
  pending:
    "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  active:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  expired: "border-border bg-muted/50 text-muted-foreground",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300",
  revoked: "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300",
  canceled: "border-border bg-muted/50 text-muted-foreground",
};
