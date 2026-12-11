"use client";

import { Radar } from "lucide-react";
import { useTranslations } from "use-intl";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { BlastRadiusPanel } from "./blast-radius-panel";

export type BlastRadiusSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceId: number | null;
  resourceLabel?: string;
};

export function BlastRadiusSheet({
  open,
  onOpenChange,
  resourceId,
  resourceLabel,
}: BlastRadiusSheetProps) {
  const t = useTranslations("blastRadius");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        data-testid="blast-radius-sheet"
        className="overflow-y-auto"
      >
        <SheetHeader className="border-b border-border pb-4">
          <SheetTitle className="flex items-center gap-2">
            <Radar className="size-4 text-primary" aria-hidden />
            {resourceLabel
              ? t("sheetTitleWithResource", { resource: resourceLabel })
              : t("sheetTitle")}
          </SheetTitle>
          <SheetDescription>{t("sheetDescription")}</SheetDescription>
        </SheetHeader>
        <div className="p-4">
          {open && resourceId !== null ? (
            <BlastRadiusPanel
              resourceId={resourceId}
              onNavigateResource={() => onOpenChange(false)}
            />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
