"use client";

import { useState } from "react";
import { Radar } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { BlastRadiusSheet } from "./blast-radius-sheet";

export type ResourceBlastRadiusButtonProps = {
  resourceId: number;
  resourceLabel: string;
  initialOpen?: boolean;
};

export function ResourceBlastRadiusButton({
  resourceId,
  resourceLabel,
  initialOpen = false,
}: ResourceBlastRadiusButtonProps) {
  const t = useTranslations("blastRadius");
  const [open, setOpen] = useState(initialOpen);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="resource-blast-radius-button"
        onClick={() => setOpen(true)}
      >
        <Radar className="mr-1.5 size-3.5" aria-hidden />
        {t("openButton")}
      </Button>
      <BlastRadiusSheet
        open={open}
        onOpenChange={setOpen}
        resourceId={resourceId}
        resourceLabel={resourceLabel}
      />
    </>
  );
}
