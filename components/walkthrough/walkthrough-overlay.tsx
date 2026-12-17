"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { useWalkthrough } from "@/components/walkthrough/walkthrough-provider";
import { getWalkthroughGuide } from "@/components/walkthrough/walkthrough-registry";
import { Button } from "@/components/ui/button";
import { OPEN_BYOA_SETTINGS_EVENT } from "@/lib/ai-assistant-prefs";
import { usePathname, useRouter } from "@/lib/router";
import { cn } from "@/lib/utils";

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PADDING = 8;
const CARD_WIDTH = 360;
const CARD_ESTIMATED_HEIGHT = 220;
const WAIT_TIMEOUT_MS = 3000;

function isElementVisible(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function queryStepTarget(
  selector: string,
  fallbackSelectors?: readonly string[],
): HTMLElement | null {
  const candidates = [selector, ...(fallbackSelectors ?? [])];
  for (const sel of candidates) {
    try {
      const found = document.querySelector(sel);
      if (found && isElementVisible(found)) {
        return found;
      }
    } catch {
      // Skip invalid CSS selector safely.
    }
  }
  // In JSDOM/unit tests where getBoundingClientRect defaults to 0x0, accept a connected match.
  for (const sel of candidates) {
    try {
      const found = document.querySelector(sel);
      if (found instanceof HTMLElement && found.isConnected) {
        return found;
      }
    } catch {
      // Skip invalid selector.
    }
  }
  return null;
}

function measurePaddedRect(el: HTMLElement): HighlightRect | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return null;
  }
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const top = Math.max(4, rect.top - PADDING);
  const left = Math.max(4, rect.left - PADDING);
  const right = Math.min(vw - 4, rect.right + PADDING);
  const bottom = Math.min(vh - 4, rect.bottom + PADDING);
  return {
    top,
    left,
    width: Math.max(24, right - left),
    height: Math.max(24, bottom - top),
  };
}

function computeCardPosition(rect: HighlightRect | null): {
  top: number;
  left: number;
  centered: boolean;
} {
  const vw = typeof window !== "undefined" ? window.innerWidth || 1280 : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight || 800 : 800;
  const cardW = Math.min(CARD_WIDTH, vw - 24);
  if (!rect) {
    return {
      top: Math.max(24, Math.round((vh - CARD_ESTIMATED_HEIGHT) / 2)),
      left: Math.max(12, Math.round((vw - cardW) / 2)),
      centered: true,
    };
  }

  const gap = 14;
  const clampLeft = (raw: number) =>
    Math.max(12, Math.min(vw - cardW - 12, Math.round(raw)));
  const clampTop = (raw: number) =>
    Math.max(12, Math.min(vh - CARD_ESTIMATED_HEIGHT - 12, Math.round(raw)));

  // Prefer below target
  if (rect.top + rect.height + gap + CARD_ESTIMATED_HEIGHT <= vh - 12) {
    return {
      top: Math.round(rect.top + rect.height + gap),
      left: clampLeft(rect.left),
      centered: false,
    };
  }
  // Try above target
  if (rect.top - gap - CARD_ESTIMATED_HEIGHT >= 12) {
    return {
      top: Math.round(rect.top - gap - CARD_ESTIMATED_HEIGHT),
      left: clampLeft(rect.left),
      centered: false,
    };
  }
  // Try right of target
  if (rect.left + rect.width + gap + cardW <= vw - 12) {
    return {
      top: clampTop(rect.top),
      left: Math.round(rect.left + rect.width + gap),
      centered: false,
    };
  }
  // Try left of target
  if (rect.left - gap - cardW >= 12) {
    return {
      top: clampTop(rect.top),
      left: Math.round(rect.left - gap - cardW),
      centered: false,
    };
  }
  return {
    top: Math.max(24, Math.round((vh - CARD_ESTIMATED_HEIGHT) / 2)),
    left: Math.max(12, Math.round((vw - cardW) / 2)),
    centered: true,
  };
}

export function WalkthroughOverlay() {
  const t = useTranslations("walkthrough");
  const { activeGuideId, stepIndex, nextStep, prevStep, stopWalkthrough } =
    useWalkthrough();
  const pathname = usePathname();
  const router = useRouter();

  const guide = useMemo(
    () => getWalkthroughGuide(activeGuideId),
    [activeGuideId],
  );
  const totalSteps = guide?.steps.length ?? 0;
  const clampedIndex = Math.min(stepIndex, Math.max(0, totalSteps - 1));
  const step = guide?.steps[clampedIndex] ?? null;

  const [targetRect, setTargetRect] = useState<HighlightRect | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const targetElRef = useRef<HTMLElement | null>(null);

  // Stop cleanly if an unknown guideId was triggered.
  useEffect(() => {
    if (activeGuideId && !guide) {
      stopWalkthrough();
    }
  }, [activeGuideId, guide, stopWalkthrough]);

  // Escape key closes walkthrough cleanly.
  useEffect(() => {
    if (!guide) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        stopWalkthrough();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [guide, stopWalkthrough]);

  // Navigate to step route if needed and optionally open BYOA settings.
  useEffect(() => {
    if (!step) return;
    if (step.route && pathname !== step.route) {
      router.push(step.route);
    }
    if (step.openByoaSettings && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(OPEN_BYOA_SETTINGS_EVENT));
    }
  }, [pathname, router, step]);

  // Locate target element with MutationObserver + polling up to 3s, then track geometry with rAF.
  useEffect(() => {
    if (!step) return;
    let disposed = false;
    let rafId = 0;
    let observer: MutationObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let scrolledOnce = false;
    targetElRef.current = null;

    const syncRect = () => {
      if (disposed) return;
      const el = targetElRef.current;
      if (!el || !el.isConnected) {
        setTargetRect(null);
        return;
      }
      setTargetRect(measurePaddedRect(el));
    };

    const scheduleSync = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(syncRect);
    };

    const attachElement = (el: HTMLElement) => {
      targetElRef.current = el;
      setTargetMissing(false);
      if (!scrolledOnce && typeof el.scrollIntoView === "function") {
        scrolledOnce = true;
        try {
          el.scrollIntoView({
            behavior: "smooth",
            block: "center",
            inline: "nearest",
          });
        } catch {
          // Ignore scrollIntoView errors in non-browser environments.
        }
      }
      syncRect();
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(scheduleSync);
        resizeObserver.observe(el);
      }
    };

    const tryLocate = (): boolean => {
      const el = queryStepTarget(step.selector, step.fallbackSelectors);
      if (el) {
        attachElement(el);
        return true;
      }
      return false;
    };

    const startedAt = Date.now();
    const initialFound = tryLocate();
    if (!initialFound) {
      setTargetRect(null);
      setTargetMissing(false);
    }

    if (typeof MutationObserver !== "undefined" && document.body) {
      observer = new MutationObserver(() => {
        if (!targetElRef.current || !targetElRef.current.isConnected) {
          tryLocate();
        } else {
          scheduleSync();
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    }

    const pollTimer = window.setInterval(() => {
      if (disposed) return;
      if (targetElRef.current && targetElRef.current.isConnected) {
        syncRect();
        return;
      }
      const found = tryLocate();
      if (!found && Date.now() - startedAt >= WAIT_TIMEOUT_MS) {
        setTargetMissing(true);
        window.clearInterval(pollTimer);
      }
    }, 150);

    window.addEventListener("resize", scheduleSync);
    window.addEventListener("scroll", scheduleSync, true);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearInterval(pollTimer);
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("scroll", scheduleSync, true);
    };
  }, [step, pathname]);

  if (!guide || !step) return null;

  const isFirst = clampedIndex === 0;
  const isLast = clampedIndex === totalSteps - 1;
  const cardPos = computeCardPosition(targetRect);

  return (
    <div
      data-testid="walkthrough-overlay"
      data-guide-id={guide.id}
      data-step-id={step.id}
      className="pointer-events-none fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="false"
      aria-label={t("overlayAriaLabel")}
    >
      {/* Translucent scrim leaving the highlighted target element uncovered and clickable */}
      {targetRect ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-auto fixed inset-x-0 top-0 bg-slate-950/55 transition-all duration-200"
            style={{ height: `${Math.max(0, targetRect.top)}px` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-auto fixed left-0 bg-slate-950/55 transition-all duration-200"
            style={{
              top: `${targetRect.top}px`,
              width: `${Math.max(0, targetRect.left)}px`,
              height: `${targetRect.height}px`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-auto fixed right-0 bg-slate-950/55 transition-all duration-200"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.left + targetRect.width}px`,
              height: `${targetRect.height}px`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-auto fixed inset-x-0 bottom-0 bg-slate-950/55 transition-all duration-200"
            style={{ top: `${targetRect.top + targetRect.height}px` }}
          />

          {/* Non-blocking highlight ring + numbered step badge */}
          <div
            data-testid="walkthrough-spotlight-ring"
            className="pointer-events-none fixed rounded-xl border-2 border-violet-500 shadow-[0_0_0_4px_rgba(139,92,246,0.24)] transition-all duration-200"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.left}px`,
              width: `${targetRect.width}px`,
              height: `${targetRect.height}px`,
            }}
          >
            <span
              data-testid="walkthrough-step-badge"
              className="absolute -top-3 -left-3 flex size-7 items-center justify-center rounded-full bg-violet-600 font-mono text-xs font-bold text-white shadow-md ring-2 ring-background"
            >
              {clampedIndex + 1}
            </span>
          </div>
        </>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-auto fixed inset-0 bg-slate-950/55"
        />
      )}

      {/* Smartly positioned floating instruction card */}
      <div
        data-testid="walkthrough-card"
        data-centered={cardPos.centered ? "true" : "false"}
        style={{
          top: `${cardPos.top}px`,
          left: `${cardPos.left}px`,
          width: "min(360px, calc(100vw - 24px))",
        }}
        className="pointer-events-auto fixed rounded-xl border border-violet-500/40 bg-popover text-popover-foreground shadow-2xl ring-1 ring-violet-500/20"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border bg-violet-500/10 px-3.5 py-2.5 rounded-t-xl">
          <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {t("stepHeader", {
                current: clampedIndex + 1,
                total: totalSteps,
              })}
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("close")}
            data-testid="walkthrough-close"
            onClick={stopWalkthrough}
            className="size-6 shrink-0"
          >
            <X className="size-3.5" />
          </Button>
        </div>

        <div className="space-y-2 px-4 py-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            {t(guide.titleKey)}
          </p>
          <h3
            data-testid="walkthrough-step-title"
            className="text-sm font-semibold text-foreground"
          >
            {t(step.titleKey)}
          </h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t(step.descriptionKey)}
          </p>
          {step.actionHintKey ? (
            <p className="rounded-md border border-violet-500/25 bg-violet-500/8 px-2.5 py-1.5 text-[11px] font-medium text-violet-800 dark:text-violet-200">
              {t(step.actionHintKey)}
            </p>
          ) : null}
          {targetMissing ? (
            <p
              data-testid="walkthrough-fallback-hint"
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
            >
              {t("targetNotVisibleHint")}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3.5 py-2.5 rounded-b-xl">
          <div
            className="flex items-center gap-1"
            aria-label={t("progressLabel", {
              current: clampedIndex + 1,
              total: totalSteps,
            })}
          >
            {guide.steps.map((s, idx) => (
              <span
                key={s.id}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  idx === clampedIndex
                    ? "w-4 bg-violet-600 dark:bg-violet-400"
                    : idx < clampedIndex
                      ? "w-1.5 bg-violet-400/70"
                      : "w-1.5 bg-muted-foreground/30",
                )}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={isFirst}
              data-testid="walkthrough-prev"
              onClick={prevStep}
              className="gap-1 text-xs"
            >
              <ArrowLeft className="size-3" aria-hidden="true" />
              {t("prev")}
            </Button>
            <Button
              type="button"
              size="xs"
              data-testid="walkthrough-next"
              onClick={() => nextStep(totalSteps)}
              className="gap-1 bg-violet-600 text-xs text-white hover:bg-violet-700"
            >
              {isLast ? (
                <>
                  <Check className="size-3" aria-hidden="true" />
                  {t("finish")}
                </>
              ) : (
                <>
                  {t("next")}
                  <ArrowRight className="size-3" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
