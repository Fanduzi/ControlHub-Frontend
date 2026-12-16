"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { AlertTriangle, CheckCircle2, Loader2, Shield } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import type {
  DisclosurePolicy,
  DisclosurePolicyScope,
  DisclosurePolicyUpsertRequest,
} from "@/types/query-disclosure";
import {
  listDisclosurePolicies,
  createDisclosurePolicy,
  updateDisclosurePolicy,
  deleteDisclosurePolicy,
} from "@/services/query-disclosure";
import { getQueryTargets } from "@/services/query-targets";
import {
  canBrowseDisclosureCatalog,
  QueryDisclosureCatalog,
} from "@/components/settings/query-disclosure-catalog";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { useAdminRole } from "@/lib/auth-role";
import { cn } from "@/lib/utils";
import { PolicyDeleteDialog, PolicyFormDialog } from "./query-disclosure/policy-dialogs";
import {
  canDiscoverSensitiveColumns,
  DisclosureDiscoveryPanel,
} from "./query-disclosure/disclosure-discovery-panel";
import { DisclosurePolicyTable } from "./query-disclosure/policy-table";
import { DisclosureTargetSelector } from "./query-disclosure/target-selector";
import { EMPTY_FORM, MODE_OPTIONS, type PolicyFormData } from "./query-disclosure/types";

type QueryDisclosureSettingsProps = {
  targets: QueryTarget[];
  pageInfo: PageInfo;
  environmentId?: number | null;
  initialTargetId?: number;
  initialDatabase?: string;
  openCatalog?: boolean;
};

/**
 * Admin-only disclosure policy management surface (Phase 38Q).
 *
 * Follows the same hydration-safe admin gate pattern as
 * QueryCredentialSettings: SSR and first client render both produce the
 * loading skeleton. Non-admin users see a "managed by administrators"
 * message.
 */
export function QueryDisclosureSettings({
  targets,
  pageInfo,
  environmentId,
  initialTargetId,
  initialDatabase,
  openCatalog = false,
}: QueryDisclosureSettingsProps) {
  const t = useTranslations("queryDisclosureSettings");
  const isAdmin = useAdminRole();

  const [explicitSelectedTargetId, setSelectedTargetId] = useState<number | null>(
    targets.some((target) => target.resourceId === initialTargetId) ? initialTargetId! : null,
  );
  const [targetList, setTargetList] = useState<QueryTarget[]>(targets);
  const [targetPageInfo, setTargetPageInfo] = useState<PageInfo>(pageInfo);
  const [prevServerProps, setPrevServerProps] = useState({ targets, pageInfo });
  const [targetSearch, setTargetSearch] = useState("");
  const [readyOnly, setReadyOnly] = useState(false);
  if (prevServerProps.targets !== targets || prevServerProps.pageInfo !== pageInfo) {
    setPrevServerProps({ targets, pageInfo });
    setTargetList(targets);
    setTargetPageInfo(pageInfo);
    setTargetSearch("");
  }
  const displayedTargets = useMemo(() => {
    const ordered = [...targetList].sort((a, b) => {
      if (initialTargetId !== undefined) {
        if (a.resourceId === initialTargetId && b.resourceId !== initialTargetId) {
          return -1;
        }
        if (b.resourceId === initialTargetId && a.resourceId !== initialTargetId) {
          return 1;
        }
      }
      const aReady = a.readiness === "ready" ? 0 : 1;
      const bReady = b.readiness === "ready" ? 0 : 1;
      return aReady - bReady;
    });
    return readyOnly
      ? ordered.filter((target) => target.readiness === "ready")
      : ordered;
  }, [targetList, readyOnly, initialTargetId]);
  const readyCount = useMemo(
    () => targetList.filter((target) => target.readiness === "ready").length,
    [targetList],
  );
  const hasVisibleExplicitSelection =
    explicitSelectedTargetId !== null &&
    displayedTargets.some(
      (target) => target.resourceId === explicitSelectedTargetId,
    );
  const selectedTargetId = hasVisibleExplicitSelection
    ? explicitSelectedTargetId
    : isAdmin && displayedTargets.length > 0
      ? displayedTargets[0].resourceId
      : null;
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [targetLoadError, setTargetLoadError] = useState<string | null>(null);
  const targetLoadAttemptRef = useRef(0);

  const loadTargetPage = useCallback(
    async (page: number, q = targetSearch) => {
      if (environmentId === null) return;
      const attempt = ++targetLoadAttemptRef.current;
      setTargetsLoading(true);
      setTargetLoadError(null);
      try {
        const response = await getQueryTargets({
          page,
          pageSize: targetPageInfo.pageSize,
          ...(q.trim() && { q: q.trim() }),
          ...(typeof environmentId === "number" && { environmentId }),
        });
        if (attempt !== targetLoadAttemptRef.current) return;
        setTargetList(response.items);
        setTargetPageInfo(response.pageInfo);
      } catch {
        if (attempt !== targetLoadAttemptRef.current) return;
        setTargetLoadError(t("targetLoadError"));
      } finally {
        if (attempt === targetLoadAttemptRef.current) {
          setTargetsLoading(false);
        }
      }
    },
    [environmentId, t, targetPageInfo.pageSize, targetSearch],
  );

  const [policyPage, setPolicyPage] = useState<{ targetId: number; items: DisclosurePolicy[] } | null>(null);
  const policyAttempt = useRef(0);
  const selectedTargetIdRef = useRef<number | null>(selectedTargetId);
  useEffect(() => {
    selectedTargetIdRef.current = selectedTargetId;
  }, [selectedTargetId]);
  const policies = policyPage?.targetId === selectedTargetId ? policyPage?.items ?? [] : [];
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [pinnedForm, setPinnedForm] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<DisclosurePolicy | null>(null);
  const [deletingPolicy, setDeletingPolicy] = useState<DisclosurePolicy | null>(null);
  const [latchedDeletingPolicy, clearLatchedDeletingPolicy] = useLatchedValue(
    deletingPolicy,
    deleteDialogOpen,
  );
  const [formData, setFormData] = useState<PolicyFormData>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const fetchPolicies = useCallback(
    async (targetId: number) => {
      const attempt = ++policyAttempt.current;
      setLoading(true);
      setError(null);
      try {
        const response = await listDisclosurePolicies(targetId);
        if (attempt === policyAttempt.current) setPolicyPage({ targetId, items: response.items });
      } catch {
        if (attempt === policyAttempt.current) {
          setError(t("loadError"));
          setPolicyPage(null);
        }
      } finally {
        if (attempt === policyAttempt.current) setLoading(false);
      }
    },
    [t],
  );

  const policyLoadKey = isAdmin && selectedTargetId !== null ? selectedTargetId : null;
  const [prevPolicyLoadKey, setPrevPolicyLoadKey] = useState<number | null>(null);
  if (prevPolicyLoadKey !== policyLoadKey) {
    setPrevPolicyLoadKey(policyLoadKey);
    if (policyLoadKey !== null) {
      setLoading(true);
      setError(null);
    }
  }

  useEffect(() => {
    if (policyLoadKey === null) {
      return () => {
        policyAttempt.current += 1;
      };
    }
    const attempt = ++policyAttempt.current;
    void listDisclosurePolicies(policyLoadKey)
      .then((response) => {
        if (attempt === policyAttempt.current) {
          setPolicyPage({ targetId: policyLoadKey, items: response.items });
        }
      })
      .catch(() => {
        if (attempt === policyAttempt.current) {
          setError(t("loadError"));
          setPolicyPage(null);
        }
      })
      .finally(() => {
        if (attempt === policyAttempt.current) setLoading(false);
      });
    return () => {
      policyAttempt.current += 1;
    };
  }, [policyLoadKey, t]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);

  function openCreateDialog() {
    setPinnedForm(false);
    setEditingPolicy(null);
    setFormData({
      ...EMPTY_FORM,
      targetResourceId: selectedTargetId ?? 0,
    });
    setFormDialogOpen(true);
  }

  function openEditDialog(policy: DisclosurePolicy) {
    setPinnedForm(true);
    setEditingPolicy(policy);
    setFormData({
      targetResourceId: policy.targetResourceId,
      databaseName: policy.databaseName,
      schemaName: policy.schemaName ?? "",
      objectName: policy.objectName,
      columnName: policy.columnName,
      mode: policy.mode,
    });
    setFormDialogOpen(true);
  }

  function openCatalogColumn(scope: DisclosurePolicyScope, policy?: DisclosurePolicy) {
    if (policy) {
      openEditDialog(policy);
      return;
    }
    setPinnedForm(true);
    setEditingPolicy(null);
    setFormData({ ...scope, schemaName: scope.schemaName ?? "", mode: "masked_no_copy" });
    setFormDialogOpen(true);
  }

  function openDeleteDialog(policy: DisclosurePolicy) {
    setDeletingPolicy(policy);
    setDeleteDialogOpen(true);
  }

  async function handleSubmitForm() {
    if (!formData.databaseName.trim() || !formData.objectName.trim() || !formData.columnName.trim()) {
      return;
    }
    setSubmitting(true);
    const body: DisclosurePolicyUpsertRequest = {
      targetResourceId: formData.targetResourceId,
      databaseName: pinnedForm ? formData.databaseName : formData.databaseName.trim(),
      ...(formData.schemaName !== "" && { schemaName: formData.schemaName }),
      objectName: pinnedForm ? formData.objectName : formData.objectName.trim(),
      columnName: pinnedForm ? formData.columnName : formData.columnName.trim(),
      mode: formData.mode,
    };
    try {
      if (editingPolicy) {
        await updateDisclosurePolicy(body);
        setFeedback({ type: "success", message: t("updateSuccess") });
      } else {
        await createDisclosurePolicy(body);
        setFeedback({ type: "success", message: t("createSuccess") });
      }
      setFormDialogOpen(false);
      if (selectedTargetId !== null) {
        void fetchPolicies(selectedTargetId);
      }
    } catch {
      setFeedback({
        type: "error",
        message: t("operationError"),
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteDialogOpen || submitting || !deletingPolicy) return;
    setSubmitting(true);
    try {
      await deleteDisclosurePolicy({
        targetResourceId: deletingPolicy.targetResourceId,
        databaseName: deletingPolicy.databaseName,
        ...(deletingPolicy.schemaName !== undefined && { schemaName: deletingPolicy.schemaName }),
        objectName: deletingPolicy.objectName,
        columnName: deletingPolicy.columnName,
      });
      setFeedback({ type: "success", message: t("deleteSuccess") });
      setDeleteDialogOpen(false);
      setDeletingPolicy(null);
      if (selectedTargetId !== null) {
        void fetchPolicies(selectedTargetId);
      }
    } catch {
      setFeedback({
        type: "error",
        message: t("deleteError"),
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (isAdmin === null) {
    return (
      <div className="flex h-[400px] items-center justify-center rounded-xl border border-border bg-card">
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          aria-hidden
        />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex h-[400px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
        <Shield className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">
          {t("managedByAdmin")}
        </p>
      </div>
    );
  }

  const selectedTarget =
    selectedTargetId !== null
      ? displayedTargets.find((target) => target.resourceId === selectedTargetId)
      : undefined;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={cn(
            "ch-arrival flex items-center gap-2 rounded-lg border p-3 text-sm",
            feedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive",
          )}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          ) : (
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
          )}
          {feedback.message}
        </div>
      )}

      <DisclosureTargetSelector
        targetList={displayedTargets}
        readyCount={readyCount}
        readyOnly={readyOnly}
        onToggleReadyOnly={() => setReadyOnly((prev) => !prev)}
        selectedTarget={selectedTarget}
        targetSearch={targetSearch}
        targetPageInfo={targetPageInfo}
        targetsLoading={targetsLoading}
        targetLoadError={targetLoadError}
        onSearchChange={(value) => {
          setTargetSearch(value);
          void loadTargetPage(1, value);
        }}
        onSelectTarget={setSelectedTargetId}
        onLoadPage={(page) => void loadTargetPage(page)}
      />

      {selectedTarget && canBrowseDisclosureCatalog(selectedTarget) && (
        <QueryDisclosureCatalog
          key={selectedTarget.resourceId}
          target={selectedTarget}
          initialDatabase={selectedTarget.resourceId === initialTargetId ? initialDatabase : undefined}
          initiallyOpen={openCatalog && selectedTarget.resourceId === initialTargetId}
          policies={loading || error || policyPage?.targetId !== selectedTargetId ? null : policies}
          onSelect={openCatalogColumn}
          onBulkSaved={(result) => {
            if (selectedTargetIdRef.current !== result.targetResourceId) {
              return;
            }
            setFeedback({
              type: "success",
              message: t("bulkSaveSuccess", {
                upserted: result.upserted,
                deleted: result.deleted,
                total: result.total,
              }),
            });
            void fetchPolicies(result.targetResourceId);
          }}
        />
      )}

      {selectedTarget && canDiscoverSensitiveColumns(selectedTarget) && (
        <DisclosureDiscoveryPanel
          key={`discovery-${selectedTarget.resourceId}`}
          target={selectedTarget}
          onTightened={(tightenedTargetId) => {
            if (selectedTargetIdRef.current === tightenedTargetId) {
              void fetchPolicies(tightenedTargetId);
            }
          }}
        />
      )}

      {selectedTargetId !== null && (
        <DisclosurePolicyTable
          policies={policies}
          loading={loading}
          error={error}
          onCreate={openCreateDialog}
          onEdit={openEditDialog}
          onDelete={openDeleteDialog}
        />
      )}

      <PolicyFormDialog
        open={formDialogOpen}
        onOpenChange={setFormDialogOpen}
        editingPolicy={editingPolicy}
        pinned={pinnedForm}
        postgres={selectedTarget?.connectionContext.engine === "postgresql" || !!formData.schemaName}
        formData={formData}
        onFormDataChange={setFormData}
        onSubmit={handleSubmitForm}
        submitting={submitting}
        modeOptions={MODE_OPTIONS}
      />

      <PolicyDeleteDialog
        open={deleteDialogOpen}
        deletingPolicy={deletingPolicy}
        latchedDeletingPolicy={latchedDeletingPolicy}
        submitting={submitting}
        onOpenChange={(nextOpen) => {
          setDeleteDialogOpen(nextOpen);
          if (!nextOpen) {
            setDeletingPolicy(null);
          }
        }}
        onOpenChangeComplete={(open) => {
          if (!open) {
            clearLatchedDeletingPolicy();
          }
        }}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeletingPolicy(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
