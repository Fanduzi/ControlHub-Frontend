"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { useTranslations } from "use-intl";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { XIcon } from "lucide-react";

/* ─── Right-side sheet resizable width ─── */
const SHEET_WIDTH_KEY = "controlhub.sheetWidth";
const DEFAULT_SHEET_WIDTH = 960;
const MIN_SHEET_WIDTH = 720;
const MAX_SHEET_WIDTH_RATIO = 0.92;

function clampSheetWidth(w: number): number {
  if (typeof window === "undefined") return w;
  const max = window.innerWidth * MAX_SHEET_WIDTH_RATIO;
  return Math.max(MIN_SHEET_WIDTH, Math.min(w, max));
}

function readSheetWidth(): number {
  if (typeof window === "undefined") return DEFAULT_SHEET_WIDTH;
  try {
    const raw = localStorage.getItem(SHEET_WIDTH_KEY);
    if (raw) {
      const n = Number(raw);
      if (!Number.isNaN(n) && n >= MIN_SHEET_WIDTH) {
        return clampSheetWidth(n);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_SHEET_WIDTH;
}

function persistSheetWidth(w: number): void {
  try {
    localStorage.setItem(SHEET_WIDTH_KEY, String(w));
  } catch {
    // ignore
  }
}

const SheetOpenContext = React.createContext(true);

function Sheet({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: SheetPrimitive.Root.Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(
    Boolean(defaultOpen),
  );
  const isOpen = open !== undefined ? open : uncontrolledOpen;
  const handleOpenChange: SheetPrimitive.Root.Props["onOpenChange"] = (
    nextOpen,
    eventDetails,
  ) => {
    onOpenChange?.(nextOpen, eventDetails);
    if (open === undefined && !eventDetails.isCanceled) {
      setUncontrolledOpen(nextOpen);
    }
  };

  return (
    <SheetOpenContext.Provider value={isOpen}>
      <SheetPrimitive.Root
        data-slot="sheet"
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </SheetOpenContext.Provider>
  );
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "ch-overlay-backdrop fixed inset-0 z-50 bg-black/20 dark:bg-black/52 supports-backdrop-filter:backdrop-blur-[1px]",
        className,
      )}
      {...props}
    />
  );
}

const emptySheetSubscribe = () => () => {};

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  onOverlayClick,
  inert,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;
  onOverlayClick?: () => void;
}) {
  const t = useTranslations("common");
  const isOpen = React.useContext(SheetOpenContext);
  const isRight = side === "right";
  const popupRef = React.useRef<HTMLDivElement>(null);
  const resizeHandleRef = React.useRef<HTMLDivElement>(null);
  const hydrated = React.useSyncExternalStore(
    emptySheetSubscribe,
    () => true,
    () => false,
  );
  const [resizedWidth, setResizedWidth] = React.useState<number | null>(null);
  const sheetWidth = resizedWidth ?? (hydrated && isRight ? readSheetWidth() : DEFAULT_SHEET_WIDTH);
  const dragging = React.useRef(false);
  const activePointerId = React.useRef<number | null>(null);
  const dragOrigin = React.useRef({ x: 0, width: 0 });

  // Clamp on viewport resize
  React.useEffect(() => {
    if (!isRight) return;
    const onResize = () =>
      setResizedWidth((w) => clampSheetWidth(w ?? readSheetWidth()));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isRight]);

  const [isDragging, setIsDragging] = React.useState(false);

  const finishResizeDrag = React.useCallback((pointerId?: number) => {
    if (!dragging.current) return;
    if (
      pointerId !== undefined &&
      activePointerId.current !== null &&
      pointerId !== activePointerId.current
    ) {
      return;
    }
    dragging.current = false;
    activePointerId.current = null;
    setIsDragging(false);
    document.body.classList.remove("select-none");
    if (popupRef.current) {
      const raw = parseInt(popupRef.current.style.width, 10);
      if (!Number.isNaN(raw)) {
        const final = clampSheetWidth(raw);
        setResizedWidth(final);
        persistSheetWidth(final);
      }
    }
  }, []);

  const cancelResizeDrag = React.useCallback(() => {
    if (!dragging.current) return;
    const pointerId = activePointerId.current;
    dragging.current = false;
    activePointerId.current = null;
    if (
      pointerId !== null &&
      resizeHandleRef.current?.hasPointerCapture?.(pointerId)
    ) {
      resizeHandleRef.current.releasePointerCapture?.(pointerId);
    }
    if (popupRef.current && isRight) {
      popupRef.current.style.width = `${sheetWidth}px`;
    }
    setIsDragging(false);
    document.body.classList.remove("select-none");
  }, [isRight, sheetWidth]);

  const prevOpenRef = React.useRef(isOpen);
  React.useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!isOpen) {
      cancelResizeDrag();
      if (wasOpen && typeof document !== "undefined") {
        // Guard against browser focus-restoration horizontal scroll drift while
        // Base UI releases its document scroll lock on narrow mobile viewports.
        const resetHorizontalDrift = () => {
          if (document.documentElement.scrollLeft !== 0) {
            document.documentElement.scrollLeft = 0;
          }
          if (document.body.scrollLeft !== 0) {
            document.body.scrollLeft = 0;
          }
        };
        resetHorizontalDrift();
        const timer = window.setTimeout(resetHorizontalDrift, 0);
        return () => window.clearTimeout(timer);
      }
    }
  }, [isOpen, cancelResizeDrag]);

  React.useEffect(() => {
    return () => {
      if (dragging.current) {
        dragging.current = false;
        activePointerId.current = null;
        document.body.classList.remove("select-none");
      }
    };
  }, []);

  const rightStyle = isRight
    ? {
        width: `${sheetWidth}px`,
        maxWidth: `${MAX_SHEET_WIDTH_RATIO * 100}vw`,
      }
    : undefined;

  return (
    <SheetPortal>
      {onOverlayClick ? (
        <SheetOverlay
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            window.setTimeout(onOverlayClick, 0);
          }}
        />
      ) : (
        <SheetOverlay />
      )}
      <SheetPrimitive.Popup
        ref={popupRef}
        data-slot="sheet-content"
        data-side={side}
        initialFocus={false}
        inert={!isOpen || inert || undefined}
        className={cn(
          "ch-sheet-surface fixed z-50 flex flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-xl data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:max-w-full data-[side=bottom]:overflow-x-clip data-[side=bottom]:border-t data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:max-w-[100vw] data-[side=left]:border-r data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:border-l data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:max-w-full data-[side=top]:overflow-x-clip data-[side=top]:border-b data-[side=left]:sm:max-w-sm dark:shadow-black/60",
          className,
        )}
        style={rightStyle}
        {...props}
      >
        {isRight && (
          <div
            ref={resizeHandleRef}
            data-dragging={isDragging ? "true" : undefined}
            className="absolute inset-y-0 left-0 z-10 hidden w-1.5 cursor-col-resize touch-none transition-colors duration-[var(--motion-micro)] hover:bg-primary/35 active:bg-primary/55 data-[dragging=true]:bg-primary/55 sm:block"
            onPointerDown={(e) => {
              if (dragging.current) return;
              dragging.current = true;
              activePointerId.current = e.pointerId;
              setIsDragging(true);
              dragOrigin.current = { x: e.clientX, width: sheetWidth };
              document.body.classList.add("select-none");
              e.currentTarget.setPointerCapture?.(e.pointerId);
              e.preventDefault();
            }}
            onPointerMove={(e) => {
              if (
                !dragging.current ||
                activePointerId.current !== e.pointerId ||
                !popupRef.current
              ) {
                return;
              }
              const delta = dragOrigin.current.x - e.clientX;
              const next = clampSheetWidth(dragOrigin.current.width + delta);
              popupRef.current.style.width = `${next}px`;
            }}
            onPointerUp={(e) => finishResizeDrag(e.pointerId)}
            onPointerCancel={(e) => finishResizeDrag(e.pointerId)}
            onLostPointerCapture={(e) => finishResizeDrag(e.pointerId)}
          />
        )}
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            render={
              <button
                type="button"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon-sm" }),
                  "absolute top-3 right-3",
                )}
              />
            }
          >
            <XIcon />
            <span className="sr-only">{t("close")}</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Popup>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-0.5 p-4", className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  );
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-base font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
