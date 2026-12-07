# Hooks

Shared React lifecycle hooks.

## Members

| File | Responsibility |
|---|---|
| `use-debounce.ts` | Returns a stable delayed callback, replacing pending calls and cancelling pending work when its owner unmounts or when `cancel()` is invoked (e.g. a Clear filters action racing a pending keystroke) |
| `use-latched-value.ts` | Latches the last non-nullish value across exit transitions so closing sheets/popups keep rendering content until unmounted |
| `use-media-query.ts` | SSR- and test-safe `useSyncExternalStore` wrapper around `window.matchMedia` for responsive breakpoints |

## Interfaces

- `useDebounceCallback(callback, delay)` invokes only the latest scheduled call after `delay` milliseconds while the owner remains mounted.

## Dependencies

- Upstream: client components that debounce user input
- Downstream: React callback, effect, and ref primitives
