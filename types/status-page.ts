export type StatusPageOperationalStatus =
  | "operational"
  | "degraded"
  | "partial_outage"
  | "major_outage"
  | "maintenance";

export type StatusUpdatePhase =
  | "investigating"
  | "identified"
  | "monitoring"
  | "resolved";

export const STATUS_UPDATE_PHASES: readonly StatusUpdatePhase[] = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
];

export type StatusUpdateImpactLevel = "none" | "minor" | "major" | "critical";

export const STATUS_UPDATE_IMPACTS: readonly StatusUpdateImpactLevel[] = [
  "none",
  "minor",
  "major",
  "critical",
];

export type StatusPageComponent = {
  id: number;
  resourceId: number;
  resourceName: string;
  environmentSlug: string;
  environmentTier: string;
  displayName: string;
  componentGroup: string;
  description: string;
  displayOrder: number;
  isPublished: boolean;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type StatusPageComponentListResponse = {
  items: StatusPageComponent[];
};

export type StatusPageComponentCreateRequest = {
  resourceId: number;
  displayName: string;
  componentGroup?: string;
  description?: string;
  displayOrder?: number;
  isPublished?: boolean;
};

export type StatusPageComponentPatchRequest = {
  displayName?: string;
  componentGroup?: string;
  description?: string;
  displayOrder?: number;
  isPublished?: boolean;
};

export type IncidentStatusUpdate = {
  id: number;
  incidentId: number;
  statusPhase: StatusUpdatePhase;
  impactLevel: StatusUpdateImpactLevel;
  headline: string;
  message: string;
  isPublished: boolean;
  authorUserId: number;
  authorDisplayName: string | null;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type IncidentStatusUpdateListResponse = {
  items: IncidentStatusUpdate[];
};

export type IncidentStatusUpdateCreateRequest = {
  statusPhase: StatusUpdatePhase;
  impactLevel: StatusUpdateImpactLevel;
  headline: string;
  message: string;
  isPublished?: boolean;
};

export type IncidentStatusUpdatePatchRequest = {
  statusPhase?: StatusUpdatePhase;
  impactLevel?: StatusUpdateImpactLevel;
  headline?: string;
  message?: string;
  isPublished?: boolean;
};

export type StatusOverviewSLOSummary = {
  sliKind: "probe_availability" | "incident_availability";
  targetPercent: number;
  actualPercent: number | null;
  budgetStatus:
    | "healthy"
    | "warning"
    | "critical"
    | "exhausted"
    | "insufficient_data";
  dataStatus: "ok" | "insufficient_data";
};

export type StatusOverviewComponent = {
  id: number;
  displayName: string;
  componentGroup: string;
  description: string;
  displayOrder: number;
  status: StatusPageOperationalStatus;
  slo30d: StatusOverviewSLOSummary | null;
};

export type StatusOverviewComponentGroup = {
  name: string;
  status: StatusPageOperationalStatus;
  components: StatusOverviewComponent[];
};

export type StatusOverviewIncidentUpdate = {
  id: number;
  statusPhase: StatusUpdatePhase;
  impactLevel: StatusUpdateImpactLevel;
  headline: string;
  message: string;
  createdAt: string;
  updatedAt: string;
};

export type StatusOverviewIncident = {
  incidentId: number;
  incidentKey: string;
  status: "triggered" | "acknowledged" | "mitigated" | "resolved";
  severity: "p1" | "p2" | "p3" | "p4";
  currentPhase: StatusUpdatePhase;
  currentImpact: StatusUpdateImpactLevel;
  headline: string;
  latestUpdateAt: string;
  affectedComponentIds: number[];
  updates: StatusOverviewIncidentUpdate[];
};

export type StatusOverviewMaintenanceWindow = {
  id: number;
  name: string;
  status: "in_progress" | "scheduled";
  startsAt: string;
  endsAt: string;
  affectedComponentIds: number[];
};

export type StatusOverviewResponse = {
  overallStatus: StatusPageOperationalStatus;
  generatedAt: string;
  groups: StatusOverviewComponentGroup[];
  activeIncidents: StatusOverviewIncident[];
  recentIncidents: StatusOverviewIncident[];
  maintenanceWindows: StatusOverviewMaintenanceWindow[];
};
