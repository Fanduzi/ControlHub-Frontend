export const MACHINE_PRINCIPAL_SCOPES = [
  { value: "inventory:read", label: "Inventory read" },
  { value: "relations:read", label: "Relations read" },
  { value: "governed-select", label: "Governed select" },
  { value: "audit:read", label: "Audit read" },
  { value: "named-views:read", label: "Named views read" },
  { value: "deployments:write", label: "Deployments write" },
] as const;

export const PERSONAL_MACHINE_SCOPES = [
  { value: "governed-select", label: "Governed select" },
  { value: "inventory:read", label: "Inventory read" },
  { value: "relations:read", label: "Relations read" },
  { value: "investigations:read", label: "Investigations read" },
  { value: "investigations:draft", label: "Investigations draft" },
  { value: "ops:read", label: "SRE operations read" },
  { value: "postmortem:draft", label: "Postmortem draft" },
  { value: "sql_change:draft", label: "SQL change draft" },
  { value: "query_access:request", label: "Query access request" },
] as const;

export type PersonalMachineScope = (typeof PERSONAL_MACHINE_SCOPES)[number]["value"];

/** Backend wire scopes that may appear on machine credentials outside interactive pickers. */
export type AdditionalServiceMachineScope =
  | "inventory:ingest"
  | "health:write"
  | "inventory:catalog-sync";

/** Full 15-scope wire enum matching Backend OpenAPI MachineScope. */
export type MachineScope =
  | (typeof MACHINE_PRINCIPAL_SCOPES)[number]["value"]
  | PersonalMachineScope
  | AdditionalServiceMachineScope;

export type MachineCredential = {
  id: number;
  machinePrincipalId: number;
  scopes: MachineScope[];
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  rotatedFromCredentialId: number | null;
  createdAt: string;
};

export type MachinePrincipal = {
  id: number;
  name: string;
  createdByUserId: number;
  /** Person who owns a personal token; absent for administrator service principals. */
  ownerUserId?: number | null;
  createdAt: string;
};

/** Safe lifecycle metadata returned by list endpoints. */
export type MachineCredentialLifecycle = Pick<
  MachineCredential,
  "id" | "createdAt" | "expiresAt" | "lastUsedAt" | "revokedAt"
> & {
  scopes?: MachineScope[];
};

export type MachinePrincipalListItem = MachinePrincipal & {
  ownerInvalidated?: boolean;
  credentials: MachineCredentialLifecycle[];
};

export type MachinePrincipalListResponse = {
  items: MachinePrincipalListItem[];
};

export type MachinePrincipalCreateRequest = {
  name: string;
  scopes: MachineScope[];
  expiresAt?: string;
};

export type MachineCredentialRotateRequest = {
  scopes: MachineScope[];
  expiresAt?: string;
};

export type MachineCredentialIssue = {
  principal: MachinePrincipal;
  credential: MachineCredential;
  secret: string;
};
