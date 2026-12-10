"use client";

import type { ReactNode, RefObject } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function TopologyExpandedDialog({
  open,
  byoaClosingExpanded,
  byoaOpen,
  byoaHandoffRef,
  exitExpandedRef,
  expandButtonRef,
  panelFocusFallbackRef,
  hasGraphSurface,
  controls,
  content,
  onOpenChange,
}: {
  open: boolean;
  byoaClosingExpanded: boolean;
  byoaOpen: boolean;
  byoaHandoffRef: RefObject<boolean>;
  exitExpandedRef: RefObject<HTMLButtonElement | null>;
  expandButtonRef: RefObject<HTMLButtonElement | null>;
  panelFocusFallbackRef: RefObject<HTMLSpanElement | null>;
  hasGraphSurface: boolean;
  controls: ReactNode;
  content: ReactNode;
  onOpenChange: (nextOpen: boolean) => void;
}) {
  const t = useTranslations();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {!byoaClosingExpanded && !byoaOpen && (
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="ch-overlay-backdrop fixed inset-0 z-50 bg-background/80 backdrop-blur-xs" />
          <DialogPrimitive.Popup
            initialFocus={exitExpandedRef}
            finalFocus={() =>
              byoaHandoffRef.current
                ? document.getElementById("byoa-drawer-close") ?? false
                : expandButtonRef.current ?? panelFocusFallbackRef.current
            }
            inert={!open || undefined}
            aria-label={t("topology.title")}
            data-testid="topology-expanded-overlay"
            className="ch-overlay-backdrop fixed inset-0 z-50 flex flex-col bg-background/95 outline-none backdrop-blur-xs"
          >
            <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <DialogPrimitive.Title className="truncate text-sm font-medium text-foreground">
                  {t("topology.title")}
                </DialogPrimitive.Title>
                <Button
                  ref={exitExpandedRef}
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => onOpenChange(false)}
                  data-testid="topology-exit-expanded"
                >
                  {t("topology.collapseButton")}
                </Button>
              </div>
              <div className="min-w-0">{controls}</div>
            </div>
            <div
              className={cn(
                "flex min-h-0 flex-1 flex-col gap-2",
                hasGraphSurface ? "px-4 pt-2" : "overflow-y-auto p-4",
              )}
            >
              {content}
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      )}
    </DialogPrimitive.Root>
  );
}
