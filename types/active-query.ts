export type ActiveQueryActorType = "operator" | "machine";

export interface ActiveQueryItem {
  activeId: string;
  targetResourceId: number;
  targetDisplayName: string;
  engine: string;
  database: string | null;
  schema: string | null;
  actorType: ActiveQueryActorType;
  actorUserId: number | null;
  actorEmail: string | null;
  actorMachinePrincipalId: number | null;
  actorMachinePrincipalName: string | null;
  ownerUserId: number | null;
  startedAt: string;
  elapsedMs: number;
  cancelRequested: boolean;
  canKill: boolean;
}

export interface ActiveQueryListResponse {
  items: ActiveQueryItem[];
}

export interface KillActiveQueryRequest {
  reason?: string;
}

export interface KillActiveQueryResponse {
  activeId: string;
  status: "cancel_requested";
  killedByUserId: number;
  killedAt: string;
}
