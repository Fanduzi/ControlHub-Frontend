"use client";

import { useEffect, useState } from "react";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { getResourceViewModel } from "@/lib/view-models";
import type {
  ResourceDetailViewModel,
  ResourceListViewModel,
} from "@/types/view-models";

import { ResourceDetailSheet } from "./resource-detail-sheet";

type ResourceDetailSheetLoaderProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resource: ResourceListViewModel | null;
};

export function ResourceDetailSheetLoader({
  open,
  onOpenChange,
  resource,
}: ResourceDetailSheetLoaderProps) {
  const operatorSession = useOperatorSession();
  const sessionReady = !operatorSession.provided || !operatorSession.loading;
  const includeAuditEvents =
    !operatorSession.provided || operatorSession.identity?.role === "admin";
  const [detailResource, setDetailResource] =
    useState<ResourceDetailViewModel | null>(null);
  const [failedResourceId, setFailedResourceId] = useState<number | null>(null);
  const [detailRefresh, setDetailRefresh] = useState(0);
  const requestedResourceId = open ? (resource?.id ?? null) : null;
  const loadError =
    requestedResourceId !== null && failedResourceId === requestedResourceId;
  const loading =
    requestedResourceId !== null &&
    detailResource?.id !== requestedResourceId &&
    !loadError;

  useEffect(() => {
    let cancelled = false;

    if (!requestedResourceId || !sessionReady) {
      return undefined;
    }

    const loader = includeAuditEvents
      ? getResourceViewModel(requestedResourceId)
      : getResourceViewModel(requestedResourceId, { includeAuditEvents: false });

    loader
      .then((nextResource) => {
        if (!cancelled) {
          setFailedResourceId(null);
          setDetailResource(nextResource);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDetailResource(null);
          setFailedResourceId(requestedResourceId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [detailRefresh, includeAuditEvents, requestedResourceId, sessionReady]);

  return (
    <ResourceDetailSheet
      open={open}
      onOpenChange={onOpenChange}
      resource={
        detailResource?.id === requestedResourceId ? detailResource : resource
      }
      loading={loading}
      loadError={loadError}
      onRetryLoad={() => {
        setFailedResourceId(null);
        setDetailRefresh((value) => value + 1);
      }}
      onArchiveChange={() => {
        setFailedResourceId(null);
        setDetailResource(null);
        setDetailRefresh((value) => value + 1);
      }}
    />
  );
}
