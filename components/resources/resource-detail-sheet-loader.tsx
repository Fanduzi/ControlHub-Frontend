"use client";

import { useEffect, useState } from "react";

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

    if (!requestedResourceId) {
      return undefined;
    }

    getResourceViewModel(requestedResourceId)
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
  }, [detailRefresh, requestedResourceId]);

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
