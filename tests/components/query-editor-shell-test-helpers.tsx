import { NextIntlClientProvider } from "next-intl";
import { render, renderHook } from "@testing-library/react";

import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import * as byoaCopilot from "@/components/byoa/byoa-copilot-provider";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { QueryWorkbench } from "@/components/query/query-workbench";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import { SchemaCatalog } from "@/lib/schema-catalog";
import enMessages from "@/messages/en.json";
import { buildQueryTarget, type DeepPartial } from "@/tests/fixtures/query-targets";
import type {
  QueryExecuteResponse,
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

export function buildReadyTarget(overrides: DeepPartial<QueryTarget> = {}): QueryTarget {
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
    ...overrides,
  });
}

export function renderCopilotWithWorksheet() {
  const target = buildReadyTarget();
  const store = new SchemaCatalog();
  return renderHook(byoaCopilot.useByoaCopilot, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
            onActiveTargetChange={() => {}} schemaStore={store} />
          {children}
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    ),
  });
}

export function renderReady(
  target: QueryTarget = buildReadyTarget(),
  messages: Record<string, unknown> = enMessages,
  locale = "en",
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <QueryWorkbench
        targets={[target]}
        pageInfo={pageInfoFor([target])}
        initialFilters={EMPTY_FILTERS}
      />
    </NextIntlClientProvider>,
  );
}

export function buildExecuteResponse(
  overrides: Partial<QueryExecuteResponse> = {},
): QueryExecuteResponse {
  const response: QueryExecuteResponse = {
    executionId: 1001,
    status: "success",
    targetResourceId: 30,
    engine: "mysql",
    columns: [
      col("id", "BIGINT", false),
      col("name", "VARCHAR", true),
    ],
    rows: [
      [1, "orders-api"],
      [2, null],
    ],
    rowCount: 2,
    truncated: false,
    durationMs: 18,
    limitApplied: 100,
    executedAt: "2026-06-22T08:30:00Z",
    ...overrides,
  };
  // Derived default: an aligned all-false matrix unless the test overrides
  // cellTruncated explicitly (including `undefined` for missing-matrix cases).
  if (!("cellTruncated" in overrides)) {
    response.cellTruncated = (Array.isArray(response.rows) ? response.rows : []).map(
      (row) => (Array.isArray(row) ? row : []).map(() => false),
    );
  }
  return response;
}
