"use client";

import { useEffect, useId, useRef, type RefObject } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useTranslations } from "use-intl";
import { ExternalLink, Lock, Radar, X } from "lucide-react";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/blocks/status-badge";
import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";
import { cn } from "@/lib/utils";
import type { TopologyNodeData } from "@/lib/topology-mapper";

type TopologyNodePopupProps = {
  open: boolean;
  data: TopologyNodeData;
  position: { x: number; y: number };
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onByoaTriggered?: () => void;
  onCloseComplete?: () => void;
  onNavigate: (path: string) => void;
  onInspectBlastRadius?: (resourceId: number, label: string) => void;
  getRoleLabel: (role: string) => string | null;
  getTypeLabel: (resourceType: string) => string;
  buildAgentContext?: () => AgentContextEnvelopeV1;
  agentContextKey?: string;
  agentContextDisabled?: boolean;
};

export function TopologyNodePopup({
  open,
  data,
  position,
  returnFocusRef,
  onClose,
  onByoaTriggered,
  onCloseComplete,
  onNavigate,
  onInspectBlastRadius,
  getRoleLabel,
  getTypeLabel,
  buildAgentContext,
  agentContextKey,
  agentContextDisabled = false,
}: TopologyNodePopupProps) {
  const t = useTranslations();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const byoaHandoffRef = useRef(false);
  useEffect(() => {
    if (open) byoaHandoffRef.current = false;
  }, [open, data]);

  const isRestricted = data.restricted === true;
  const resolvedTitle = isRestricted
    ? t("topology.restrictedResource")
    : data.displayName || data.name || `#${data.id}`;

  const isDb = data.resourceType === "database_instance" ||
    data.resourceType === "database_cluster" ||
    data.resourceType === "database_proxy";
  const addressParts: string[] = [];
  if (data.ip) addressParts.push(data.ip);
  if (data.port) addressParts.push(String(data.port));
  const address = addressParts.join(":");

  const roleLabel = getRoleLabel(data.topologyRole);
  const datacenter = data.labels?.datacenter || data.labels?.dc;
  const zone = data.labels?.zone || data.labels?.az;

  const POPUP_WIDTH = 300;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  let px = position.x;
  let py = position.y;
  if (px + POPUP_WIDTH > vw - 16) px = position.x - POPUP_WIDTH - 56;
  if (py + 400 > vh - 16) py = Math.max(16, vh - 420);
  px = Math.max(16, px);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) onCloseComplete?.();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          forceRender
          className="ch-overlay-backdrop fixed inset-0 z-[60] bg-black/15 dark:bg-black/40"
          data-testid="topology-node-popup-overlay"
        />
        <DialogPrimitive.Popup
          id={popupId}
          initialFocus={closeButtonRef}
          finalFocus={() => {
            if (byoaHandoffRef.current) {
              const active = document.activeElement;
              if (active instanceof Element && active !== document.body && active !== document.documentElement &&
                !document.getElementById(popupId)?.contains(active)) return false;
              return document.getElementById("byoa-drawer-close") ?? false;
            }
            return returnFocusRef?.current ?? false;
          }}
          inert={!open || undefined}
          className="ch-popover-surface fixed z-[60] min-w-[280px] max-w-[min(340px,calc(100vw-2rem))] rounded-xl border border-border bg-card p-4 shadow-xl ring-1 ring-foreground/10 outline-none dark:shadow-black/50 dark:ring-white/12"
          style={{ left: px, top: py }}
          aria-label={`${resolvedTitle} details`}
          data-testid="topology-node-popup"
        >
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {isRestricted ? (
                <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                isDb &&
                data.resourceSubtype && (
                  <DbTypeIcon subtype={data.resourceSubtype} className="size-4 shrink-0" />
                )
              )}
              <DialogPrimitive.Title className="truncate text-sm font-medium text-foreground">
                {resolvedTitle}
              </DialogPrimitive.Title>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label={t("common.close")}
              onClick={onClose}
              className="ch-interactive shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring/50"
              data-testid="topology-node-popup-close"
            >
              <X className="size-4" />
            </button>
          </div>

          {isRestricted ? (
            <div className="space-y-2.5 text-xs" data-testid="topology-node-popup-restricted">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("common.fields.resourceType")}</span>
                <span className="text-foreground">{getTypeLabel(data.resourceType)}</span>
              </div>
              <p className="rounded-md border border-dashed border-border bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
                {t("topology.restrictedDescription")}
              </p>
            </div>
          ) : (
            <>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("common.fields.resourceType")}</span>
              <span className="text-foreground">{getTypeLabel(data.resourceType)}</span>
            </div>
            {data.resourceSubtype && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("common.fields.engine")}</span>
                <div className="flex items-center gap-1">
                  {isDb && <DbTypeIcon subtype={data.resourceSubtype} className="size-3" />}
                  <span className="text-foreground capitalize">{data.resourceSubtype}</span>
                </div>
              </div>
            )}
            {data.hostname && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("common.fields.hostname")}</span>
                <span className="font-mono text-foreground">{data.hostname}</span>
              </div>
            )}
            {address && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("topology.address")}</span>
                <span className="font-mono text-foreground">{address}</span>
              </div>
            )}
            {datacenter && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("topology.datacenter")}</span>
                <span className="text-foreground">{datacenter}</span>
              </div>
            )}
            {zone && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("topology.zone")}</span>
                <span className="text-foreground">{zone}</span>
              </div>
            )}
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">{t("common.fields.status")}</span>
              <div className="flex gap-1">
                <StatusBadge status={data.healthStatus} tone="health" className="text-[10px]" />
                <StatusBadge status={data.lifecycleStatus} tone="lifecycle" className="text-[10px]" />
              </div>
            </div>
            {roleLabel && (
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">{t("topology.roles.generic")}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{roleLabel}</span>
              </div>
            )}
            {data.problems && data.problems.length > 0 && (
              <div className="flex justify-between items-start">
                <span className="text-muted-foreground">{t("topology.problemsTitle")}</span>
                <div className="flex flex-col gap-0.5 items-end">
                  {data.problems.map((p, i) => (
                    <span key={i} className={cn("text-[10px] font-medium", p.severity === "critical" ? "text-red-500" : "text-amber-500")}>
                      {t.has(`topology.problemCodes.${p.code}`)
                        ? t(`topology.problemCodes.${p.code}`)
                        : t("topology.problemUnknown")}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-border pt-3">
            <Button
              variant="outline"
              size="sm"
              className="flex-1 gap-2"
              disabled={!open}
              onClick={() => {
                if (!open) return;
                onClose();
                onNavigate(`/resources/${data.id}`);
              }}
            >
              <ExternalLink className="size-3" />
              {t("topology.viewDetails")}
            </Button>
            {onInspectBlastRadius ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={!open}
                data-testid="topology-node-blast-radius-button"
                onClick={() => {
                  if (!open) return;
                  onClose();
                  onInspectBlastRadius(data.id, resolvedTitle);
                }}
              >
                <Radar className="size-3" />
                {t("blastRadius.openButton")}
              </Button>
            ) : null}
            {buildAgentContext ? (
              <>
                <CopyAgentContextButton
                  buildEnvelope={buildAgentContext}
                  contextKey={agentContextKey}
                  compact
                  disabled={!open || agentContextDisabled}
                  data-testid="topology-node-copy-agent-context"
                />
                <ByoaTriggerButton
                  action="topology_qa"
                  buildEnvelope={buildAgentContext}
                  compact
                  disabled={!open || agentContextDisabled}
                  onBeforeOpen={() => {
                    byoaHandoffRef.current = true;
                    onClose();
                    onByoaTriggered?.();
                  }}
                  data-testid="topology-node-byoa-trigger"
                />
              </>
            ) : null}
          </div>
            </>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
