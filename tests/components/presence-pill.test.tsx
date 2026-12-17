import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PresencePill } from "@/components/app-shell/presence-pill";
import zhCN from "@/messages/zh-CN.json";

describe("PresencePill", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("sends heartbeat on mount, displays live online count, opens online list, and switches duration ranges (today / 7d / 30d)", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/presence/heartbeat") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          clientId?: string;
          osLabel?: string;
        };
        expect(body.clientId).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
        expect(body.osLabel).toBeTruthy();
        return Response.json({
          ok: true,
          onlineCount: 2,
          todayMinutes: 14,
          serverTime: new Date().toISOString(),
        });
      }
      if (url.includes("/presence?range=")) {
        const range = new URL(url, "http://localhost").searchParams.get("range") ?? "today";
        const multiplier = range === "30d" ? 30 : range === "7d" ? 7 : 1;
        return Response.json({
          range,
          onlineWindowSeconds: 120,
          onlineCount: 2,
          onlineUsers: [
            {
              userId: 1,
              displayName: "范博施",
              avatarKey: "corgi",
              role: "admin",
              osLabel: "macOS",
              lastSeenAt: new Date().toISOString(),
              todayMinutes: 14,
              isCurrentUser: true,
            },
            {
              userId: 2,
              displayName: "林值班",
              avatarKey: "otter",
              role: "editor",
              osLabel: "Linux",
              lastSeenAt: new Date().toISOString(),
              todayMinutes: 9,
              isCurrentUser: false,
            },
          ],
          durationSummary: {
            range,
            activeUserCount: 2,
            totalMinutes: 23 * multiplier,
            items: [
              {
                userId: 1,
                displayName: "范博施",
                avatarKey: "corgi",
                role: "admin",
                minutes: 14 * multiplier,
                isOnline: true,
                isCurrentUser: true,
              },
              {
                userId: 2,
                displayName: "林值班",
                avatarKey: "otter",
                role: "editor",
                minutes: 9 * multiplier,
                isOnline: true,
                isCurrentUser: false,
              },
            ],
          },
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <PresencePill
          operator={{
            userId: 1,
            displayName: "范博施",
            avatarKey: "corgi",
            role: "admin",
          }}
          autoHeartbeat
        />
      </IntlProvider>,
    );

    const pill = screen.getByTestId("topbar-presence-pill");
    await waitFor(() => expect(pill).toHaveTextContent("2 人在线"));

    // Open popover -> Online tab shows both users, OS badge, and Me badge.
    await user.click(pill);
    expect(await screen.findByTestId("presence-online-list")).toBeVisible();
    expect(screen.getByTestId("presence-online-user-1")).toHaveTextContent("范博施");
    expect(screen.getByTestId("presence-online-user-1")).toHaveTextContent("macOS");
    expect(screen.getByTestId("presence-me-badge")).toHaveTextContent("我");
    expect(screen.getByTestId("presence-online-user-2")).toHaveTextContent("林值班");

    // Switch to Duration Stats tab -> toggle 7d and 30d.
    await user.click(screen.getByTestId("presence-tab-duration"));
    expect(await screen.findByTestId("presence-duration-summary")).toHaveTextContent(
      "2 人 · 合计 23 分钟",
    );

    await user.click(screen.getByTestId("presence-range-7d"));
    await waitFor(() =>
      expect(screen.getByTestId("presence-duration-summary")).toHaveTextContent(
        "2 人 · 合计 161 分钟",
      ),
    );

    await user.click(screen.getByTestId("presence-range-30d"));
    await waitFor(() =>
      expect(screen.getByTestId("presence-duration-summary")).toHaveTextContent(
        "2 人 · 合计 690 分钟",
      ),
    );
  });

  it("ignores out-of-order Today refresh responses when 30d is active and shows error/retry alert on failed range fetch", async () => {
    const user = userEvent.setup();
    const delayedTodayRefresh = Promise.withResolvers<Response>();
    let todayCalls = 0;
    let fail7d = true;

    const makePresencePayload = (range: "today" | "7d" | "30d", totalMinutes: number) =>
      Response.json({
        range,
        onlineWindowSeconds: 120,
        onlineCount: 2,
        onlineUsers: [
          {
            userId: 1,
            displayName: "Alice",
            avatarKey: "corgi",
            role: "admin",
            osLabel: "macOS",
            lastSeenAt: new Date().toISOString(),
            todayMinutes: 12,
            isCurrentUser: true,
          },
        ],
        durationSummary: {
          range,
          activeUserCount: 1,
          totalMinutes,
          items: [
            {
              userId: 1,
              displayName: "Alice",
              avatarKey: "corgi",
              role: "admin",
              minutes: totalMinutes,
              isOnline: true,
              isCurrentUser: true,
            },
          ],
        },
      });

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/presence/heartbeat") && init?.method === "POST") {
        return Response.json({
          ok: true,
          onlineCount: 2,
          todayMinutes: 12,
          serverTime: new Date().toISOString(),
        });
      }
      if (url.includes("/presence?range=today")) {
        todayCalls += 1;
        if (todayCalls === 1) return makePresencePayload("today", 12);
        return delayedTodayRefresh.promise;
      }
      if (url.includes("/presence?range=30d")) {
        return makePresencePayload("30d", 360);
      }
      if (url.includes("/presence?range=7d")) {
        if (fail7d) return new Response("boom", { status: 500 });
        return makePresencePayload("7d", 84);
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <PresencePill
          operator={{ userId: 1, displayName: "Alice", avatarKey: "corgi", role: "admin" }}
          autoHeartbeat={false}
        />
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("topbar-presence-pill"));
    await user.click(await screen.findByTestId("presence-tab-duration"));
    expect(await screen.findByTestId("presence-duration-summary")).toHaveTextContent("12 分钟");

    // Trigger manual Refresh on Today (delayed), then immediately switch to 30d.
    await user.click(screen.getByTestId("presence-refresh-button"));
    await user.click(screen.getByTestId("presence-range-30d"));
    expect(await screen.findByTestId("presence-duration-summary")).toHaveTextContent("360 分钟");

    // Release delayed Today refresh (12 min) -> 30d MUST stay 360 min!
    await act(async () => {
      delayedTodayRefresh.resolve(makePresencePayload("today", 12));
      await Promise.resolve();
    });
    expect(screen.getByTestId("presence-duration-summary")).toHaveTextContent("360 分钟");

    // Switch to 7d which fails -> must show error/retry alert and NOT display stale 30d/Today totals!
    await user.click(screen.getByTestId("presence-range-7d"));
    expect(await screen.findByTestId("presence-error-alert")).toBeVisible();
    expect(screen.queryByTestId("presence-duration-summary")).toBeNull();

    // Retry succeeds -> displays 7d totals cleanly.
    fail7d = false;
    await user.click(screen.getByTestId("presence-retry-button"));
    expect(await screen.findByTestId("presence-duration-summary")).toHaveTextContent("84 分钟");
    expect(screen.queryByTestId("presence-error-alert")).toBeNull();
  });

  it("ignores delayed mount heartbeat so it never overwrites a newer online count", async () => {
    const delayedMountBeat = Promise.withResolvers<Response>();
    let beatCalls = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/presence/heartbeat") && init?.method === "POST") {
        beatCalls += 1;
        if (beatCalls === 1) return delayedMountBeat.promise;
        return Response.json({
          ok: true,
          onlineCount: 7,
          todayMinutes: 20,
          serverTime: new Date().toISOString(),
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(
        <IntlProvider locale="zh-CN" messages={zhCN}>
          <PresencePill
            operator={{ userId: 1, displayName: "Alice", avatarKey: "corgi", role: "admin" }}
            autoHeartbeat
          />
        </IntlProvider>,
      );

      expect(beatCalls).toBe(1);
      // Advance past 5s visibility throttle and dispatch visibilitychange -> returns 7 immediately.
      await act(async () => {
        vi.advanceTimersByTime(6000);
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await waitFor(() =>
        expect(screen.getByTestId("topbar-presence-pill")).toHaveTextContent("7 人在线"),
      );

      // Now resolve the delayed mount heartbeat returning stale count 2 -> must NOT overwrite 7!
      await act(async () => {
        delayedMountBeat.resolve(
          Response.json({
            ok: true,
            onlineCount: 2,
            todayMinutes: 10,
            serverTime: new Date().toISOString(),
          }),
        );
        await Promise.resolve();
      });
      expect(screen.getByTestId("topbar-presence-pill")).toHaveTextContent("7 人在线");
    } finally {
      vi.useRealTimers();
    }
  });
});
