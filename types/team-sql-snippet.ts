import type { PageInfo } from "@/types/resource";

export type TeamSQLSnippetEngine = "mysql" | "postgresql" | "tidb" | "clickhouse";

export const TEAM_SNIPPET_ENGINES: readonly TeamSQLSnippetEngine[] = [
  "mysql",
  "tidb",
  "postgresql",
  "clickhouse",
] as const;

export const MAX_TEAM_SNIPPET_BYTES = 16_384;
export const MAX_TEAM_SNIPPET_TAGS = 8;
export const TEAM_SNIPPET_TAG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export type TeamSQLSnippet = {
  id: number;
  name: string;
  description: string;
  engineType: TeamSQLSnippetEngine;
  statement: string;
  tags: string[];
  isGlobal: boolean;
  owningTeamId: number | null;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  teamName?: string | null;
  environmentName?: string | null;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type TeamSQLSnippetListParams = {
  engine?: TeamSQLSnippetEngine;
  teamId?: number;
  tag?: string;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type TeamSQLSnippetListResponse = {
  items: TeamSQLSnippet[];
  pageInfo: PageInfo;
};

export type TeamSQLSnippetCreateRequest = {
  name: string;
  description?: string;
  engineType: TeamSQLSnippetEngine;
  statement: string;
  tags?: string[];
  isGlobal?: boolean;
  owningTeamId?: number;
  scopeEnvironmentId?: number;
  scopeOwnerId?: number;
};

export type TeamSQLSnippetPatchRequest = {
  expectedVersion: number;
  name?: string;
  description?: string;
  engineType?: TeamSQLSnippetEngine;
  statement?: string;
  tags?: string[];
};
