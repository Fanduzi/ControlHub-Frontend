import { render, screen, waitFor } from "@testing-library/react";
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
});
