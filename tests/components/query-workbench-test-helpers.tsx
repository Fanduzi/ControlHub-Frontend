import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen } from "@testing-library/react";

import { QueryWorkbench } from "@/components/query/query-workbench";
import { EMPTY_FILTERS, type WorkbenchFilters } from "@/lib/query-target-display";
import enMessages from "@/messages/en.json";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type {
  QueryExecutionCursorPage,
  QueryResultColumn,
} from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";

export function col(
  name: string,
  databaseType: string,
  nullable: boolean,
): QueryResultColumn {
  return { name, databaseType, nullable, displayMode: "raw_copy_allowed", copyAllowed: true };
}

export function emptyHistory(): QueryExecutionCursorPage {
  return {
    items: [],
    nextCursor: null,
  };
}

export function buildTargets(): QueryTarget[] {
  return [
    buildQueryTarget({
      resourceId: 22,
      displayName: "Analytics ClickHouse Node 01",
      resourceName: "analytics-ch-node-01",
      connectionContext: {
        environment: "Production",
        owner: "DBA Team",
        engine: "clickhouse",
        host: "prod-ch-host-01.internal",
        port: 8123,
        clusterName: "Analytics ClickHouse Cluster",
      },
      capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
      schemaPreview: [],
    }),
    buildQueryTarget({
      resourceId: 23,
      displayName: "Payment Redis Cache",
      resourceName: "payment-redis",
      connectionContext: {
        environment: "Production",
        owner: "Payments",
        engine: "redis",
        host: "redis-payment.internal",
        port: 6379,
        clusterName: "Payment Redis Cache",
      },
      capability: {
        queryKind: "redis",
        editorMode: "redis",
        languageLabel: "Redis command",
      },
      schemaPreview: [],
    }),
  ];
}

export function pageInfoFor(targets: QueryTarget[]): PageInfo {
  return {
    page: 1,
    pageSize: 50,
    totalItems: targets.length,
    totalPages: Math.max(1, Math.ceil(targets.length / 50)),
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

export function renderWorkbench(
  targets: QueryTarget[] = buildTargets(),
  messages: Record<string, unknown> = enMessages,
  initialFilters: WorkbenchFilters = EMPTY_FILTERS,
  environmentId?: number,
  initialActiveTargetId?: number | null,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <QueryWorkbench
        targets={targets}
        pageInfo={pageInfoFor(targets)}
        initialFilters={initialFilters}
        environmentId={environmentId}
        initialActiveTargetId={initialActiveTargetId}
      />
    </NextIntlClientProvider>,
  );
}

export function openConnections() {
  fireEvent.click(screen.getByRole("button", { name: "Open connections" }));
}

export function buildReadyWorkbenchTarget(): QueryTarget {
  return buildQueryTarget({
    resourceId: 30,
    displayName: "Local MySQL Dev",
    resourceName: "local-mysql-dev",
    connectionContext: {
      engine: "mysql",
      host: "127.0.0.1",
      port: 3306,
      environment: "Development",
      owner: "Platform",
      clusterName: "",
    },
    capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
    readiness: "ready",
    governance: {
      executionEnabled: true,
      credentialState: "configured_readonly_credential",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox is enabled.",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: false,
      export: false,
      saveSheet: false,
      requestAccess: false,
    },
    missingFields: [],
  });
}


/**
 * Build a target with a specific credential state for testing the governance
 * panel's credential status display.
 */
export function buildTargetWithCredentialState(
  credentialState: string,
  overrides: Record<string, unknown> = {},
): QueryTarget {
  return buildQueryTarget({
    readiness: "credential_required",
    governance: {
      executionEnabled: false,
      credentialState,
      auditRequired: true,
      safetyState: "credential_missing",
      safetyNote: "Credential required.",
      policyNotes: [],
    },
    ...overrides,
  });
}

/**
 * Render the workbench with a target that has the given credential state.
 */
export function renderWithCredentialState(
  credentialState: string,
  messages: Record<string, unknown> = enMessages,
) {
  const target = buildTargetWithCredentialState(credentialState);
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <QueryWorkbench
        targets={[target]}
        pageInfo={pageInfoFor([target])}
        initialFilters={EMPTY_FILTERS}
      />
    </NextIntlClientProvider>,
  );
}
