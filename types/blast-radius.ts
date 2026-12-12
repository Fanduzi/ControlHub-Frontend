import type { ResourceType } from "@/types/resource";

export type BlastRadiusImpactKind = "root" | "hard" | "failover" | "degraded" | "risk";

export type BlastRadiusEdgeProvenance = "manual" | "git_catalog_sync";

export type BlastRadiusNode = {
  id: number;
  resourceType: ResourceType;
  hop: number;
  impactKind: BlastRadiusImpactKind;
  restricted?: boolean;
  resourceSubtype?: string;
  name?: string;
  displayName?: string;
  environmentId?: number;
  environmentSlug?: string;
  environmentTier?: string;
  ownerId?: number;
  healthStatus?: string;
  lifecycleStatus?: string;
};

export type BlastRadiusEdge = {
  id: number;
  fromResourceId: number;
  toResourceId: number;
  relationType: string;
  impactKind: BlastRadiusImpactKind;
  provenance: BlastRadiusEdgeProvenance;
  recordedAt: string;
  dependencyAgeSeconds: number;
};

export type BlastRadiusImpactedService = {
  id: number;
  name: string;
  displayName: string;
  environmentId: number;
  environmentSlug?: string;
  environmentTier?: string;
  hop: number;
  impactKind: BlastRadiusImpactKind;
};

export type BlastRadiusImpactedTeam = {
  id: number;
  slug: string;
  name: string;
};

export type BlastRadiusResponse = {
  rootResourceId: number;
  depth: number;
  highestTier: string | null;
  impactedServices: BlastRadiusImpactedService[];
  impactedTeams: BlastRadiusImpactedTeam[];
  restrictedImpactedCount: number;
  scopeTruncated: boolean;
  truncated: boolean;
  nodes: BlastRadiusNode[];
  edges: BlastRadiusEdge[];
};

export type ProbeProtocol = "tcp" | "http" | "https" | "dns" | "tls";

export type ResourceProbeConfig = {
  resourceId: number;
  resourceType?: ResourceType;
  resourceName?: string;
  environmentId?: number;
  protocol: ProbeProtocol;
  port?: number | null;
  path?: string | null;
  expectedStatus?: number | null;
  tlsServerName?: string | null;
  targetHost?: string | null;
  enabled: boolean;
  updatedBy?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ResourceProbeConfigListResponse = {
  items: ResourceProbeConfig[];
};

export type ResourceProbeConfigUpsertRequest = {
  protocol: ProbeProtocol;
  port?: number | null;
  path?: string | null;
  expectedStatus?: number | null;
  tlsServerName?: string | null;
  targetHost?: string | null;
  enabled?: boolean;
};
