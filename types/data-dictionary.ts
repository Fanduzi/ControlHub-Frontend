export const CATALOG_NOTE_MAX_LENGTH = 1000;
export const CATALOG_NOTE_MAX_TAGS = 8;
export const CATALOG_NOTE_MAX_TAG_LENGTH = 32;
export const FAVORITE_TABLES_MAX = 100;
export const ER_GRAPH_DEFAULT_MAX_TABLES = 36;
export const ER_GRAPH_MAX_TABLES_LIMIT = 60;

export type SchemaCatalogNote = {
  id: number;
  resourceId: number;
  resourceDisplayName?: string;
  engine?: string;
  environment?: string;
  database: string;
  schema: string;
  table: string;
  column: string;
  businessNote: string;
  tags: string[];
  updatedByUserId?: number;
  updatedBy?: string;
  updatedByName?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ListCatalogNotesParams = {
  resourceId?: number;
  database?: string;
  schema?: string;
  table?: string;
  q?: string;
};

export type ListCatalogNotesResponse = {
  items: SchemaCatalogNote[];
};

export type UpsertCatalogNoteRequest = {
  resourceId: number;
  database: string;
  schema?: string;
  table: string;
  column?: string;
  businessNote: string;
  tags?: string[];
};

export type FavoriteTable = {
  id?: number;
  resourceId: number;
  database: string;
  schema: string;
  table: string;
  resourceDisplayName?: string;
  engine?: string;
  environment?: string;
  createdAt?: string;
};

export type ListFavoriteTablesResponse = {
  items: FavoriteTable[];
};

export type AddFavoriteTableRequest = {
  resourceId: number;
  database: string;
  schema?: string;
  table: string;
};

export type RemoveFavoriteTableParams = {
  resourceId: number;
  database: string;
  schema?: string;
  table: string;
};

export type DatabaseERRelationType = "foreign_key" | "inferred";

export type DatabaseERColumn = {
  name: string;
  dataType: string;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  comment?: string;
  businessNote?: string;
};

export type DatabaseERNode = {
  table: string;
  comment?: string;
  businessNote?: string;
  tags?: string[];
  isFavorite?: boolean;
  columns: DatabaseERColumn[];
};

export type DatabaseEREdge = {
  id: string;
  sourceTable: string;
  sourceColumn: string;
  targetTable: string;
  targetColumn: string;
  relationType: DatabaseERRelationType;
  joinSqlSnippet: string;
};

export type DatabaseERGraphResponse = {
  targetId: number;
  engine: string;
  database: string;
  schema: string;
  truncated: boolean;
  totalTables: number;
  nodes: DatabaseERNode[];
  edges: DatabaseEREdge[];
};

export type DatabaseERGraphParams = {
  database?: string;
  schema?: string;
  maxTables?: number;
};

export function makeTableIdentityKey(input: {
  resourceId: number;
  database: string;
  schema?: string | null;
  table: string;
}): string {
  return JSON.stringify([
    input.resourceId,
    input.database.trim(),
    (input.schema ?? "").trim(),
    input.table.trim(),
  ]);
}

export function makeNoteIdentityKey(input: {
  resourceId: number;
  database: string;
  schema?: string | null;
  table: string;
  column?: string | null;
}): string {
  return JSON.stringify([
    input.resourceId,
    input.database.trim(),
    (input.schema ?? "").trim(),
    input.table.trim(),
    (input.column ?? "").trim(),
  ]);
}
