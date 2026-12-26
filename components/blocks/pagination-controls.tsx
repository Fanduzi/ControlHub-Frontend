"use client";

import { useMemo, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { PageInfo } from "@/types/resource";

type PaginationControlsProps = {
  pageInfo: PageInfo;
  onPageChange?: (nextPage: number) => void;
  onPageSizeChange?: (nextPageSize: number) => void;
};

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function buildPageWindow(page: number, totalPages: number) {
  const start = Math.max(1, page - 1);
  const end = Math.min(totalPages, start + 2);
  const normalizedStart = Math.max(1, end - 2);

  return Array.from(
    { length: end - normalizedStart + 1 },
    (_, index) => normalizedStart + index,
  );
}

export function PaginationControls({
  pageInfo,
  onPageChange,
  onPageSizeChange,
}: PaginationControlsProps) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const pages = useMemo(
    () => buildPageWindow(pageInfo.page, pageInfo.totalPages),
    [pageInfo.page, pageInfo.totalPages],
  );
  const pageSizeOptions = useMemo(
    () =>
      Array.from(
        new Set([...DEFAULT_PAGE_SIZE_OPTIONS, pageInfo.pageSize]),
      ).sort((left, right) => left - right),
    [pageInfo.pageSize],
  );
  const hasPreviousPage = pageInfo.hasPreviousPage;
  const hasNextPage = pageInfo.hasNextPage;
  const showPageSizeSelect = !onPageChange || Boolean(onPageSizeChange);

  function navigate(nextPage: number) {
    if (onPageChange) {
      onPageChange(nextPage);
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(nextPage));
    startTransition(() => {
      router.replace(`${pathname}?${params.toString()}`);
    });
  }

  function updatePageSize(nextPageSize: string | null) {
    if (!nextPageSize) {
      return;
    }

    if (onPageSizeChange) {
      const parsed = Number.parseInt(nextPageSize, 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        onPageSizeChange(parsed);
      }
      return;
    }
    if (onPageChange) {
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    params.set("page", "1");
    params.set("pageSize", nextPageSize);
    startTransition(() => {
      router.replace(`${pathname}?${params.toString()}`);
    });
  }

  return (
    <div
      data-pagination-controls="true"
      className={cn(
        "flex flex-wrap items-center gap-2",
        isPending && "opacity-70 transition-opacity duration-[var(--motion-micro)]",
      )}
    >
      <Button
        aria-label={t("pagination.previous")}
        disabled={!hasPreviousPage}
        onClick={() => navigate(pageInfo.page - 1)}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("pagination.previousShort")}
      </Button>
      {pages.map((page) => {
        const active = page === pageInfo.page;

        return (
          <Button
            key={page}
            aria-current={active ? "page" : undefined}
            aria-label={t("pagination.page", { page })}
            className="min-w-8 tabular-nums"
            onClick={() => navigate(page)}
            size="sm"
            type="button"
            variant={active ? "default" : "outline"}
          >
            {page}
          </Button>
        );
      })}
      <Button
        aria-label={t("pagination.next")}
        disabled={!hasNextPage}
        onClick={() => navigate(pageInfo.page + 1)}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("pagination.nextShort")}
      </Button>
      {showPageSizeSelect ? (
        <Select
          value={String(pageInfo.pageSize)}
          onValueChange={updatePageSize}
        >
          <SelectTrigger
            aria-label={t("pagination.pageSize")}
            className="h-7 w-[120px] border-border bg-background"
            size="sm"
          >
            <SelectValue placeholder={t("pagination.pageSize")} />
          </SelectTrigger>
          <SelectContent>
            {pageSizeOptions.map((pageSize) => (
              <SelectItem key={pageSize} value={String(pageSize)}>
                {t("pagination.pageSizeOption", { pageSize })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}
