import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useLocation,
  useNavigate,
  useSearchParams as useRRSearchParams,
} from "react-router";

export type AppRouter = {
  push: (href: string, options?: { scroll?: boolean }) => void;
  replace: (href: string, options?: { scroll?: boolean }) => void;
  back: () => void;
  refresh: () => void;
};

type NavigationBridgeValue = {
  router: AppRouter;
  pathname: string;
  searchParams: URLSearchParams;
};

const NavigationBridgeContext = createContext<NavigationBridgeValue | null>(null);

const fallbackRouter: AppRouter = {
  push(href: string) {
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", href);
    }
  },
  replace(href: string) {
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", href);
    }
  },
  back() {
    if (typeof window !== "undefined") {
      window.history.back();
    }
  },
  refresh() {
    // No-op outside an active AppNavigationProvider.
  },
};

/**
 * Mounts inside React Router's BrowserRouter or MemoryRouter and bridges
 * React Router v7 + TanStack Query invalidation to ControlHub's navigation hooks.
 */
export function AppNavigationProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useRRSearchParams();
  const queryClient = useQueryClient();

  const router = useMemo<AppRouter>(
    () => ({
      push(href: string) {
        void navigate(href);
      },
      replace(href: string) {
        void navigate(href, { replace: true });
      },
      back() {
        void navigate(-1);
      },
      refresh() {
        void queryClient.invalidateQueries();
      },
    }),
    [navigate, queryClient],
  );

  const value = useMemo<NavigationBridgeValue>(
    () => ({
      router,
      pathname: location.pathname,
      searchParams,
    }),
    [router, location.pathname, searchParams],
  );

  return (
    <NavigationBridgeContext.Provider value={value}>
      {children}
    </NavigationBridgeContext.Provider>
  );
}

export function useRouter(): AppRouter {
  const ctx = useContext(NavigationBridgeContext);
  return ctx?.router ?? fallbackRouter;
}

export function usePathname(): string {
  const ctx = useContext(NavigationBridgeContext);
  if (ctx) return ctx.pathname;
  return typeof window !== "undefined" ? window.location.pathname : "/";
}

export function useSearchParams(): URLSearchParams {
  const ctx = useContext(NavigationBridgeContext);
  if (ctx) return ctx.searchParams;
  return new URLSearchParams(
    typeof window !== "undefined" ? window.location.search : "",
  );
}
