"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Pencil, Plus, Shield, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  deleteResourceProbeConfig,
  listResourceProbeConfigs,
  upsertResourceProbeConfig,
} from "@/services/blast-radius";
import type { ProbeProtocol } from "@/types/blast-radius";
import type { ResourceType } from "@/types/resource";

const PROBE_PROTOCOLS: readonly ProbeProtocol[] = [
  "tcp",
  "http",
  "https",
  "dns",
  "tls",
];

const TARGET_HOST_RESOURCE_TYPES: ReadonlySet<ResourceType> = new Set([
  "service",
  "database_cluster",
  "control_plane_component",
]);

function isValidIPv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

function isValidIPv6(value: string): boolean {
  if (!value.includes(":") || value.split(":").length < 3) return false;
  if (!/^[0-9a-fA-F:]+$/.test(value)) return false;
  if (value.includes(":::")) return false;
  const doubleColons = value.split("::").length - 1;
  if (doubleColons > 1) return false;
  const groups = value.split(":").filter(Boolean);
  if (doubleColons === 0 && groups.length !== 8) return false;
  if (doubleColons === 1 && groups.length >= 8) return false;
  return groups.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group));
}

function validateProbeTargetHost(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 255) return false;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    const ch = trimmed[i];
    if (
      code <= 0x20 ||
      code === 0x7f ||
      ch === "/" ||
      ch === "\\" ||
      ch === "@" ||
      ch === "?" ||
      ch === "#" ||
      ch === "%"
    ) {
      return false;
    }
  }
  if (isValidIPv4(trimmed) || isValidIPv6(trimmed)) {
    return true;
  }
  if (trimmed.includes(":")) {
    return false;
  }
  if (!validateTlsServerName(trimmed)) {
    return false;
  }
  const labels = trimmed.toLowerCase().split(".");
  const lastLabel = labels[labels.length - 1] ?? "";
  if (/^\d+$/.test(lastLabel) || /^0x[0-9a-f]+$/.test(trimmed.toLowerCase())) {
    return false;
  }
  return true;
}

function validateProbePath(path: string): boolean {
  if (!path) return true;
  if (path.length > 255 || !path.startsWith("/") || path.startsWith("//")) {
    return false;
  }
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    if (
      code <= 0x20 ||
      code === 0x7f ||
      path[i] === "@" ||
      path[i] === "\\" ||
      path[i] === "#"
    ) {
      return false;
    }
  }
  return true;
}

function validateTlsServerName(name: string): boolean {
  if (!name) return true;
  if (name.length > 255 || name.startsWith(".") || name.endsWith(".")) {
    return false;
  }
  return name
    .split(".")
    .every(
      (label) =>
        label.length > 0 &&
        label.length <= 63 &&
        /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(label),
    );
}

export type ResourceProbeConfigCardProps = {
  resourceId: number;
  resourceType?: ResourceType;
  environmentId?: number;
  isArchived?: boolean;
};

export function ResourceProbeConfigCard({
  resourceId,
  resourceType,
  environmentId,
  isArchived = false,
}: ResourceProbeConfigCardProps) {
  const t = useTranslations("probeConfig");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [protocol, setProtocol] = useState<ProbeProtocol>("tcp");
  const [port, setPort] = useState("");
  const [path, setPath] = useState("");
  const [expectedStatus, setExpectedStatus] = useState("");
  const [tlsServerName, setTlsServerName] = useState("");
  const [targetHost, setTargetHost] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDialogOpen(false);
    setDeleteOpen(false);
    setFormError(null);
    setFeedback(null);
  }, [resourceId]);

  useEffect(() => {
    if (isAdmin !== true) {
      setDialogOpen(false);
      setDeleteOpen(false);
    }
  }, [isAdmin]);

  const query = useQuery({
    queryKey: ["resource-probe-config", resourceId, environmentId ?? null],
    enabled: !isArchived,
    queryFn: async ({ signal }) => {
      const response = await listResourceProbeConfigs({
        ...(environmentId ? { environmentId } : {}),
        signal,
      });
      return (
        response.items.find((item) => item.resourceId === resourceId) ?? null
      );
    },
    retry: false,
  });

  const config = query.data ?? null;
  const isHttp = protocol === "http" || protocol === "https";
  const isTls = protocol === "https" || protocol === "tls";
  const effectiveResourceType = resourceType ?? config?.resourceType;
  const supportsTargetHost =
    effectiveResourceType !== undefined &&
    TARGET_HOST_RESOURCE_TYPES.has(effectiveResourceType);

  function openEditor() {
    if (config) {
      setProtocol(config.protocol);
      setPort(config.port != null ? String(config.port) : "");
      setPath(config.path ?? "");
      setExpectedStatus(
        config.expectedStatus != null ? String(config.expectedStatus) : "",
      );
      setTlsServerName(config.tlsServerName ?? "");
      setTargetHost(config.targetHost ?? "");
      setEnabled(config.enabled);
    } else {
      setProtocol("http");
      setPort("");
      setPath("/healthz");
      setExpectedStatus("200");
      setTlsServerName("");
      setTargetHost("");
      setEnabled(true);
    }
    setFormError(null);
    setFeedback(null);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAdmin !== true || isArchived) return;
    setFormError(null);

    let parsedPort: number | null = null;
    if (port.trim()) {
      const n = Number(port.trim());
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        setFormError(t("validation.port"));
        return;
      }
      parsedPort = n;
    }

    const trimmedPath = isHttp ? path.trim() : "";
    if (trimmedPath && !validateProbePath(trimmedPath)) {
      setFormError(t("validation.path"));
      return;
    }

    let parsedStatus: number | null = null;
    if (isHttp && expectedStatus.trim()) {
      const s = Number(expectedStatus.trim());
      if (!Number.isInteger(s) || s < 100 || s > 599) {
        setFormError(t("validation.expectedStatus"));
        return;
      }
      parsedStatus = s;
    }

    const trimmedSni = isTls ? tlsServerName.trim() : "";
    if (trimmedSni && !validateTlsServerName(trimmedSni)) {
      setFormError(t("validation.tlsServerName"));
      return;
    }

    const trimmedTargetHost = supportsTargetHost ? targetHost.trim() : "";
    if (trimmedTargetHost && !validateProbeTargetHost(trimmedTargetHost)) {
      setFormError(t("validation.targetHost"));
      return;
    }

    setSubmitting(true);
    try {
      await upsertResourceProbeConfig(resourceId, {
        protocol,
        port: parsedPort,
        path: trimmedPath || null,
        expectedStatus: parsedStatus,
        tlsServerName: trimmedSni || null,
        ...(supportsTargetHost
          ? { targetHost: trimmedTargetHost || null }
          : {}),
        enabled,
      });
      setDialogOpen(false);
      setFeedback(t("feedback.saved"));
      await queryClient.invalidateQueries({
        queryKey: ["resource-probe-config", resourceId],
      });
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (isAdmin !== true || isArchived) return;
    setDeleting(true);
    try {
      await deleteResourceProbeConfig(resourceId);
      setDeleteOpen(false);
      setFeedback(t("feedback.deleted"));
      await queryClient.invalidateQueries({
        queryKey: ["resource-probe-config", resourceId],
      });
    } catch (err) {
      setFeedback(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-3" data-testid="resource-probe-config-card">
        {feedback ? (
          <p
            role="status"
            data-testid="probe-config-feedback"
            className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
          >
            {feedback}
          </p>
        ) : null}

        {!isArchived && query.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {query.error instanceof ApiError
              ? controlledErrorCopy(tErrors, query.error)
              : tErrors("unexpected")}
          </p>
        ) : config ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Activity className="size-4 text-primary" aria-hidden />
                <Badge
                  variant="outline"
                  data-testid="probe-config-protocol-badge"
                  className="font-mono uppercase"
                >
                  {config.protocol}
                </Badge>
                <Badge
                  variant={config.enabled ? "secondary" : "outline"}
                  data-testid="probe-config-enabled-badge"
                >
                  {config.enabled ? t("status.enabled") : t("status.disabled")}
                </Badge>
              </div>
              {isAdmin === true && !isArchived ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="probe-config-edit-button"
                    onClick={openEditor}
                  >
                    <Pencil className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="probe-config-delete-button"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.remove")}
                  </Button>
                </div>
              ) : null}
            </div>

            <dl className="grid gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border border-border bg-background px-3 py-2">
                <dt className="text-muted-foreground">{t("fields.port")}</dt>
                <dd className="mt-0.5 font-mono font-medium text-foreground">
                  {config.port ?? t("fields.defaultPort")}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background px-3 py-2">
                <dt className="text-muted-foreground">{t("fields.path")}</dt>
                <dd className="mt-0.5 truncate font-mono font-medium text-foreground">
                  {config.path ?? "—"}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background px-3 py-2">
                <dt className="text-muted-foreground">
                  {t("fields.expectedStatus")}
                </dt>
                <dd className="mt-0.5 font-mono font-medium text-foreground">
                  {config.expectedStatus ?? "—"}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background px-3 py-2">
                <dt className="text-muted-foreground">
                  {t("fields.tlsServerName")}
                </dt>
                <dd className="mt-0.5 truncate font-mono font-medium text-foreground">
                  {config.tlsServerName ?? "—"}
                </dd>
              </div>
              {supportsTargetHost || config.targetHost ? (
                <div className="rounded-md border border-border bg-background px-3 py-2 sm:col-span-2 lg:col-span-4">
                  <dt className="text-muted-foreground">
                    {t("fields.targetHost")}
                  </dt>
                  <dd
                    data-testid="probe-config-target-host-value"
                    className="mt-0.5 truncate font-mono font-medium text-foreground"
                  >
                    {config.targetHost ?? "—"}
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="text-xs text-muted-foreground">
              {t("fields.updatedAt", {
                time: formatDateTime(config.updatedAt, locale),
              })}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">{t("unconfigured")}</p>
            {isAdmin === true && !isArchived ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="probe-config-create-button"
                onClick={openEditor}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("actions.configure")}
              </Button>
            ) : isAdmin === false ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Shield className="size-3.5" aria-hidden />
                {t("adminOnlyHint")}
              </span>
            ) : null}
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          data-testid="probe-config-dialog"
          className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>
              {config ? t("dialog.editTitle") : t("dialog.createTitle")}
            </DialogTitle>
            <DialogDescription>{t("dialog.description")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => void handleSubmit(e)}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="probe-protocol"
                  className="text-sm font-medium text-foreground"
                >
                  {t("fields.protocol")}
                </label>
                <select
                  id="probe-protocol"
                  data-testid="probe-protocol-select"
                  value={protocol}
                  onChange={(e) => setProtocol(e.target.value as ProbeProtocol)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {PROBE_PROTOCOLS.map((proto) => (
                    <option key={proto} value={proto}>
                      {proto.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="probe-port"
                  className="text-sm font-medium text-foreground"
                >
                  {t("fields.port")}
                </label>
                <Input
                  id="probe-port"
                  data-testid="probe-port-input"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder={t("fields.portPlaceholder")}
                  disabled={submitting}
                />
              </div>
            </div>

            {isHttp ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="probe-path"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("fields.path")}
                  </label>
                  <Input
                    id="probe-path"
                    data-testid="probe-path-input"
                    value={path}
                    onChange={(e) => setPath(e.target.value)}
                    placeholder="/healthz"
                    disabled={submitting}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="probe-expected-status"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("fields.expectedStatus")}
                  </label>
                  <Input
                    id="probe-expected-status"
                    data-testid="probe-expected-status-input"
                    type="number"
                    min={100}
                    max={599}
                    value={expectedStatus}
                    onChange={(e) => setExpectedStatus(e.target.value)}
                    placeholder="200"
                    disabled={submitting}
                  />
                </div>
              </div>
            ) : null}

            {isTls ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="probe-tls-sni"
                  className="text-sm font-medium text-foreground"
                >
                  {t("fields.tlsServerName")}
                </label>
                <Input
                  id="probe-tls-sni"
                  data-testid="probe-tls-sni-input"
                  value={tlsServerName}
                  onChange={(e) => setTlsServerName(e.target.value)}
                  placeholder="api.internal.example.com"
                  disabled={submitting}
                />
              </div>
            ) : null}

            {supportsTargetHost ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="probe-target-host"
                  className="text-sm font-medium text-foreground"
                >
                  {t("fields.targetHost")}
                </label>
                <Input
                  id="probe-target-host"
                  data-testid="probe-target-host-input"
                  value={targetHost}
                  onChange={(e) => setTargetHost(e.target.value)}
                  placeholder={t("fields.targetHostPlaceholder")}
                  disabled={submitting}
                />
                <p className="text-xs text-muted-foreground">
                  {t("fields.targetHostHint")}
                </p>
              </div>
            ) : null}

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="probe-enabled-checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("fields.enabledLabel")}</span>
            </label>

            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={submitting}
              >
                {t("dialog.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                data-testid="probe-config-submit"
              >
                <StablePendingLabel
                  pending={submitting}
                  idle={t("dialog.save")}
                  pendingLabel={t("dialog.saving")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              data-testid="probe-config-delete-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleDelete();
              }}
            >
              {deleting ? t("deleteDialog.deleting") : t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DetailPanel>
  );
}
