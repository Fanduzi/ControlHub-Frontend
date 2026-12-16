/**
 * Server-owned disclosure mode for a result column. The backend decides
 * the mode; the frontend only renders the returned decision.
 */
export type ResultDisclosureMode =
  | "raw_copy_allowed"
  | "masked_no_copy"
  | "blocked";
/**
 * Scope for a disclosure policy. Identifies exactly one column.
 */
export type DisclosurePolicyScope = {
  readonly targetResourceId: number;
  readonly databaseName: string;
  readonly schemaName?: string;
  readonly objectName: string;
  readonly columnName: string;
};

/**
 * A persisted disclosure policy.
 */
export type DisclosurePolicy = DisclosurePolicyScope & {
  readonly id: number;
  readonly mode: "raw_copy_allowed" | "masked_no_copy";
  readonly createdAt: string;
  readonly updatedAt: string;
};

/**
 * Request body for creating/updating a disclosure policy.
 */
export type DisclosurePolicyUpsertRequest = DisclosurePolicyScope & {
  readonly mode: "raw_copy_allowed" | "masked_no_copy";
};

export type DisclosureCatalog = {
  targetId: number;
  engine: "mysql" | "postgresql";
  database: string;
  schema?: string;
  truncated: boolean;
  nextPage?: number;
  tables: {
    name: string;
    comment?: string;
    columns?: { name: string; dataType: string; nullable: boolean; comment?: string }[];
  }[];
};

/**
 * Response for listing disclosure policies.
 */
export type DisclosurePolicyListResponse = {
  readonly items: DisclosurePolicy[];
};

/**
 * One column mutation in `PUT /query-disclosure-policies/bulk`.
 * Mode `"blocked"` deletes any existing policy row (fail-closed absent=blocked).
 */
export type DisclosurePolicyBulkItem = {
  readonly objectName: string;
  readonly columnName: string;
  readonly mode: ResultDisclosureMode;
};

/**
 * Request body for `PUT /query-disclosure-policies/bulk` (1..200 unique items).
 */
export type DisclosurePolicyBulkRequest = {
  readonly targetResourceId: number;
  readonly databaseName: string;
  readonly schemaName?: string;
  readonly items: readonly DisclosurePolicyBulkItem[];
};

/**
 * Response body for `PUT /query-disclosure-policies/bulk`.
 */
export type DisclosurePolicyBulkResponse = {
  readonly targetResourceId: number;
  readonly databaseName: string;
  readonly schemaName?: string;
  readonly upserted: number;
  readonly deleted: number;
  readonly total: number;
};
