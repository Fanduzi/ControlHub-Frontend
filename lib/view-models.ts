import {
  listRecentAuditEvents,
  listAuditEvents,
  listResourceAuditEvents,
} from "@/services/audits";
import { listEnvironments, listOwners } from "@/services/settings";
import {
  getOverviewMetrics,
  getOverviewSummary,
  getResourceById,
  getResourceProfileById,
  listAttentionResources,
  listClusterMembers,
  listDatabaseResources,
  listResourceRelations,
  listAllResources,
  listResources,
  listResourcesByIds,
} from "@/services/resources";
import { isActionableAttention } from "@/lib/overview-attention";
import type {
  AuditEvent,
  AuditEventListParams,
  AuditEventListResponse,
} from "@/types/audit";
import type {
  ClusterMember,
  Resource,
  ResourceDetailResponse,
  ResourceListParams,
  ResourceListResponse,
  ResourceProfileResponse,
  ResourceRelation,
} from "@/types/resource";
import type {
  AuditEventViewModel,
  AuditEventViewModelListResponse,
  ResourceRelationViewModel,
  ResourceDetailViewModel,
  ResourceListViewModel,
  ResourceListViewModelResponse,
} from "@/types/view-models";

async function buildLookupMaps(resourceIds: readonly number[] = []) {
  const [resources, environments, owners] = await Promise.all([
    listResourcesByIds(resourceIds),
    listEnvironments(),
    listOwners(),
  ]);

  return {
    resourceMap: new Map<number, Resource>(resources.map((resource) => [resource.id, resource])),
    environmentMap: new Map<number, string>(
      environments.map((environment) => [environment.id, environment.name]),
    ),
    ownerMap: new Map<number, string>(owners.map((owner) => [owner.id, owner.name])),
  };
}

function uniqueResourceIds(ids: readonly (number | null | undefined)[]): number[] {
  return [...new Set(ids.filter((id): id is number => typeof id === "number" && id > 0))];
}

async function buildListLookupMaps() {
  const [environments, owners] = await Promise.all([
    listEnvironments(),
    listOwners(),
  ]);

  return {
    environmentMap: new Map<number, string>(
      environments.map((environment) => [environment.id, environment.name]),
    ),
    ownerMap: new Map<number, string>(owners.map((owner) => [owner.id, owner.name])),
  };
}

function toRelationViewModel(
  relation: ResourceRelation,
  currentResourceId: number,
  resourceMap: Map<number, Resource>,
): ResourceRelationViewModel {
  const outgoing = relation.fromResourceId === currentResourceId;
  const relatedResourceId = outgoing
    ? relation.toResourceId
    : relation.fromResourceId;

  const relatedFromMap = resourceMap.get(relatedResourceId);
  const related = relation.relatedResource ?? (relatedFromMap
    ? { id: relatedFromMap.id, displayName: relatedFromMap.displayName, resourceType: relatedFromMap.resourceType, resourceSubtype: relatedFromMap.resourceSubtype, healthStatus: relatedFromMap.healthStatus }
    : undefined);

  return {
    ...relation,
    relatedResourceId,
    relatedResourceName:
      related?.displayName ??
      relatedFromMap?.displayName ??
      String(relatedResourceId),
    direction: outgoing ? "outgoing" : "incoming",
    relatedResource: related ?? null,
  };
}

function toAuditEventViewModel(
  event: AuditEvent,
  resourceMap: Map<number, Resource>,
  environmentMap: Map<number, string>,
): AuditEventViewModel {
  const target = event.targetResourceId === null ? undefined : resourceMap.get(event.targetResourceId);

  return {
    ...event,
    actorEmail: event.actorEmail ?? null,
    actorLabel: event.actor?.displayName || event.actorEmail || "—",
    targetResourceName: target?.displayName ?? (event.targetResourceId === null ? "—" : String(event.targetResourceId)),
    environmentLabel: target
      ? (environmentMap.get(target.environmentId) ?? String(target.environmentId))
      : "—",
  };
}

type ResourceListResult = Resource[] | ResourceListResponse;
type AuditEventListResult = AuditEvent[] | AuditEventListResponse;

function fallbackPageInfo(totalItems: number) {
  return {
    page: 1,
    pageSize: totalItems,
    totalItems,
    totalPages: totalItems > 0 ? 1 : 0,
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

function toResourceItems(response: ResourceListResult): Resource[] {
  return Array.isArray(response) ? response : response.items;
}

function toAuditEventItems(response: AuditEventListResult): AuditEvent[] {
  return Array.isArray(response) ? response : response.items;
}

function toResourcePageInfo(response: ResourceListResult) {
  return Array.isArray(response)
    ? fallbackPageInfo(response.length)
    : response.pageInfo;
}

function toAuditEventPageInfo(response: AuditEventListResult) {
  return Array.isArray(response)
    ? fallbackPageInfo(response.length)
    : response.pageInfo;
}

function toAuditEventViewModels(
  events: AuditEvent[],
  resourceMap: Map<number, Resource>,
  environmentMap: Map<number, string>,
): AuditEventViewModel[] {
  return events.map((event) =>
    toAuditEventViewModel(event, resourceMap, environmentMap),
  );
}

export async function getDatabasePostureCounts(
  params: ResourceListParams = {},
): Promise<{
  clusters: number;
  instances: number;
  proxies: number;
  total: number;
}> {
  const baseParams = {
    ...params,
    page: 1,
    pageSize: 1,
  };

  const [instanceResponse, clusterResponse, proxyResponse] = await Promise.all([
    listResources({
      ...baseParams,
      resourceType: "database_instance",
    }) as Promise<ResourceListResult>,
    listResources({
      ...baseParams,
      resourceType: "database_cluster",
    }) as Promise<ResourceListResult>,
    listResources({
      ...baseParams,
      resourceType: "database_proxy",
    }) as Promise<ResourceListResult>,
  ]);

  const instances = toResourcePageInfo(instanceResponse).totalItems;
  const clusters = toResourcePageInfo(clusterResponse).totalItems;
  const proxies = toResourcePageInfo(proxyResponse).totalItems;

  return {
    instances,
    clusters,
    proxies,
    total: clusters + instances + proxies,
  };
}

async function toResourceListViewModelResponse(
  response: ResourceListResult,
): Promise<ResourceListViewModelResponse> {
  return {
    items: await listResourceListViewModels(toResourceItems(response)),
    pageInfo: toResourcePageInfo(response),
  };
}

function toAuditEventViewModelListResponse(
  response: AuditEventListResult,
  resourceMap: Map<number, Resource>,
  environmentMap: Map<number, string>,
): AuditEventViewModelListResponse {
  return {
    items: toAuditEventViewModels(
      toAuditEventItems(response),
      resourceMap,
      environmentMap,
    ),
    pageInfo: toAuditEventPageInfo(response),
  };
}

function normalizeResourceProfile(
  profile: ResourceProfileResponse["profile"] | undefined,
): Record<string, string> {
  if (!profile) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(profile)
      .filter(([, value]) => value !== null && value !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );
}

function toResourceListViewModel(
  resource: Resource,
  {
    environmentMap,
    ownerMap,
  }: Awaited<ReturnType<typeof buildListLookupMaps>>,
): ResourceListViewModel {
  return {
    ...resource,
    environmentName:
      environmentMap.get(resource.environmentId) ?? String(resource.environmentId),
    ownerName: ownerMap.get(resource.ownerId) ?? String(resource.ownerId),
    isArchived: resource.archivedAt !== null && resource.archivedAt !== undefined,
  };
}

async function toResourceDetailViewModel(
  resource: Resource,
  inlineMembers?: ClusterMember[],
  options?: { includeAuditEvents?: boolean },
): Promise<ResourceDetailViewModel> {
  const isDatabase = resource.resourceType === "database_cluster" ||
    resource.resourceType === "database_instance";
  const includeAuditEvents = options?.includeAuditEvents ?? true;

  const [listLookups, relations, auditEvents, profileResponse, fetchedMembers] = await Promise.all([
    buildListLookupMaps(),
    listResourceRelations(resource.id),
    includeAuditEvents
      ? listResourceAuditEvents(resource.id)
      : Promise.resolve([]),
    getResourceProfileById(resource.id),
    resource.resourceType === "database_cluster"
      ? listClusterMembers(resource.id)
      : Promise.resolve(undefined),
  ]);

  const relatedIds = relations.flatMap((relation) => {
    if (relation.relatedResource) return [];
    return relation.fromResourceId === resource.id
      ? [relation.toResourceId]
      : [relation.fromResourceId];
  });
  const lookupIds = uniqueResourceIds([
    resource.clusterId,
    ...relatedIds,
    ...auditEvents.map((event) => event.targetResourceId),
  ]).filter((id) => id !== resource.id);
  const lookupResources = await listResourcesByIds(lookupIds);
  const resourceMap = new Map<number, Resource>([
    [resource.id, resource],
    ...lookupResources.map((item) => [item.id, item] as const),
  ]);
  const { environmentMap, ownerMap } = listLookups;

  const members = fetchedMembers ?? inlineMembers;
  const inferredClusterIds = resource.resourceType === "database_instance" && resource.clusterId == null
    ? relations
      .filter((relation) =>
        relation.fromResourceId === resource.id &&
        relation.relationType === "member_of" &&
        resourceMap.get(relation.toResourceId)?.resourceType === "database_cluster",
      )
      .map((relation) => relation.toResourceId)
    : [];
  const clusterId = resource.clusterId ?? (inferredClusterIds.length === 1 ? inferredClusterIds[0] : undefined);
  const clusterResource = clusterId === undefined ? undefined : resourceMap.get(clusterId);

  const auditViewModels = auditEvents.map((event) =>
    toAuditEventViewModel(event, resourceMap, environmentMap),
  );

  return {
    ...toResourceListViewModel(resource, { environmentMap, ownerMap }),
    profile: normalizeResourceProfile(profileResponse?.profile),
    relations: relations.map((relation) =>
      toRelationViewModel(relation, resource.id, resourceMap),
    ),
    auditEvents: auditViewModels,
    ...(isDatabase ? { recentAudits: auditViewModels.slice(0, 5) } : {}),
    ...(members ? { members } : {}),
    ...(clusterResource ? {
      clusterInfo: {
        id: clusterResource.id,
        displayName: clusterResource.displayName,
        healthStatus: clusterResource.healthStatus,
        lifecycleStatus: clusterResource.lifecycleStatus,
      },
    } : {}),
  };
}

async function listResourceListViewModels(
  resources: Resource[],
): Promise<ResourceListViewModel[]> {
  const lookupMaps = await buildListLookupMaps();

  return resources.map((resource) => toResourceListViewModel(resource, lookupMaps));
}

export async function listResourceViewModels(): Promise<ResourceListViewModel[]>;
export async function listResourceViewModels(
  params: ResourceListParams,
): Promise<ResourceListViewModelResponse>;
export async function listResourceViewModels(
  params?: ResourceListParams,
): Promise<ResourceListViewModel[] | ResourceListViewModelResponse> {
  if (params === undefined) {
    const response = (await listResources({})) as ResourceListResult;
    return listResourceListViewModels(toResourceItems(response));
  }

  const response = (await listResources(params)) as ResourceListResult;

  return toResourceListViewModelResponse(response);
}

export async function listAllResourceViewModels(
  params: ResourceListParams = {},
): Promise<ResourceListViewModel[]> {
  return listResourceListViewModels(await listAllResources(params));
}

export async function listOverviewResourceViewModels(
  params: ResourceListParams = {},
): Promise<{
  resources: ResourceListViewModel[];
  attentionResources: ResourceListViewModel[];
  metrics: {
    total: number;
    critical: number;
    warning: number;
    pending: number;
  };
  hasMissingHealthObservation: boolean;
}> {
  const summary = await getOverviewSummary(
    params.environmentId === undefined ? {} : { environmentId: params.environmentId },
  );
  const environmentMap = new Map<number, string>(
    summary.environments.map((environment) => [environment.id, environment.name]),
  );
  const ownerMap = new Map<number, string>(
    summary.owners.map((owner) => [owner.id, owner.name]),
  );
  const viewModels = summary.attentionResources.map((resource) =>
    toResourceListViewModel(resource, { environmentMap, ownerMap }),
  );
  const attentionResources = viewModels.filter(isActionableAttention);

  return {
    resources: viewModels,
    attentionResources,
    metrics: summary.metrics,
    hasMissingHealthObservation: summary.hasMissingHealthObservation,
  };
}

export async function listDatabaseResourceViewModels(): Promise<
  ResourceListViewModel[]
>;
export async function listDatabaseResourceViewModels(
  params: ResourceListParams,
): Promise<ResourceListViewModelResponse>;
export async function listDatabaseResourceViewModels(
  params?: ResourceListParams,
): Promise<ResourceListViewModel[] | ResourceListViewModelResponse> {
  if (params === undefined) {
    const resources = await listDatabaseResources();

    return listResourceListViewModels(resources);
  }

  const response = (await listResources({
    ...params,
    resourceType: ["database_instance", "database_cluster", "database_proxy"],
  })) as ResourceListResult;
  return toResourceListViewModelResponse(response);
}

export async function listAttentionResourceViewModels(
  params: ResourceListParams = {},
): Promise<
  ResourceListViewModel[]
> {
  const resources = await listAttentionResources(params);

  return listResourceListViewModels(resources);
}

export async function getResourceViewModel(
  resourceId: number,
  options?: { includeAuditEvents?: boolean },
): Promise<ResourceDetailViewModel | null> {
  const detailResponse = await getResourceById(resourceId);

  if (!detailResponse) {
    return null;
  }

  // Handle both wrapped { resource, members } and flat Resource responses
  const resource =
    "resource" in detailResponse
      ? (detailResponse as ResourceDetailResponse).resource
      : (detailResponse as unknown as Resource);
  const members =
    "members" in detailResponse
      ? (detailResponse as ResourceDetailResponse).members
      : undefined;

  return toResourceDetailViewModel(resource, members, options);
}

export async function listAuditEventViewModels(): Promise<AuditEventViewModel[]>;
export async function listAuditEventViewModels(
  params: AuditEventListParams,
): Promise<AuditEventViewModelListResponse>;
export async function listAuditEventViewModels(
  params?: AuditEventListParams,
): Promise<AuditEventViewModel[] | AuditEventViewModelListResponse> {
  const response = (await listAuditEvents(params ?? {})) as AuditEventListResult;
  const events = toAuditEventItems(response);
  const { resourceMap, environmentMap } = await buildLookupMaps(
    uniqueResourceIds(events.map((event) => event.targetResourceId)),
  );

  if (params === undefined) {
    return toAuditEventViewModels(events, resourceMap, environmentMap);
  }

  return toAuditEventViewModelListResponse(response, resourceMap, environmentMap);
}

export async function listRecentAuditEventViewModels(
  limit = 5,
): Promise<AuditEventViewModel[]> {
  const events = await listRecentAuditEvents(limit);
  const { resourceMap, environmentMap } = await buildLookupMaps(
    uniqueResourceIds(events.map((event) => event.targetResourceId)),
  );

  return toAuditEventViewModels(events, resourceMap, environmentMap);
}

export { getOverviewMetrics };
