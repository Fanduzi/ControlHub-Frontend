"use client";

import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

const WalkthroughOverlayLazy = lazy(() =>
  import("@/components/walkthrough/walkthrough-overlay").then((mod) => ({
    default: mod.WalkthroughOverlay,
  })),
);

export interface WalkthroughContextValue {
  activeGuideId: string | null;
  stepIndex: number;
  startWalkthrough: (guideId: string) => void;
  nextStep: (totalSteps?: number) => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  stopWalkthrough: () => void;
}

const NOOP = () => {};

const WalkthroughContext = createContext<WalkthroughContextValue>({
  activeGuideId: null,
  stepIndex: 0,
  startWalkthrough: NOOP,
  nextStep: NOOP,
  prevStep: NOOP,
  goToStep: NOOP,
  stopWalkthrough: NOOP,
});

export function WalkthroughProvider({ children }: { children: ReactNode }) {
  const [activeGuideId, setActiveGuideId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);

  const startWalkthrough = useCallback((guideId: string) => {
    const trimmed = guideId.trim();
    if (!trimmed) return;
    setActiveGuideId(trimmed);
    setStepIndex(0);
  }, []);

  const stopWalkthrough = useCallback(() => {
    setActiveGuideId(null);
    setStepIndex(0);
  }, []);

  const nextStep = useCallback((totalSteps?: number) => {
    setStepIndex((prev) => {
      if (typeof totalSteps === "number" && prev + 1 >= totalSteps) {
        setActiveGuideId(null);
        return 0;
      }
      return prev + 1;
    });
  }, []);

  const prevStep = useCallback(() => {
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goToStep = useCallback((index: number) => {
    setStepIndex(Math.max(0, Math.trunc(index)));
  }, []);

  const value = useMemo<WalkthroughContextValue>(
    () => ({
      activeGuideId,
      stepIndex,
      startWalkthrough,
      nextStep,
      prevStep,
      goToStep,
      stopWalkthrough,
    }),
    [
      activeGuideId,
      stepIndex,
      startWalkthrough,
      nextStep,
      prevStep,
      goToStep,
      stopWalkthrough,
    ],
  );

  return (
    <WalkthroughContext.Provider value={value}>
      {children}
      {activeGuideId ? (
        <Suspense fallback={null}>
          <WalkthroughOverlayLazy />
        </Suspense>
      ) : null}
    </WalkthroughContext.Provider>
  );
}

export function useWalkthrough(): WalkthroughContextValue {
  return useContext(WalkthroughContext);
}
