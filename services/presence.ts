import { apiClient } from "@/services/api-client";

export type PresenceRange = "today" | "7d" | "30d";

export interface PresenceHeartbeatRequest {
  clientId: string;
  osLabel?: string;
}

export interface PresenceHeartbeatResponse {
  ok: boolean;
  onlineCount: number;
  todayMinutes: number;
  serverTime: string;
}

export interface OnlineUserItem {
  userId: number;
  displayName: string;
  avatarKey: string;
  role: string;
  osLabel: string;
  lastSeenAt: string;
  todayMinutes: number;
  isCurrentUser: boolean;
}

export interface DurationUserItem {
  userId: number;
  displayName: string;
  avatarKey: string;
  role: string;
  minutes: number;
  isOnline: boolean;
  isCurrentUser: boolean;
}

export interface PresenceDurationSummary {
  range: PresenceRange;
  activeUserCount: number;
  totalMinutes: number;
  items: DurationUserItem[];
}

export interface PresenceResponse {
  range: PresenceRange;
  onlineWindowSeconds: number;
  onlineCount: number;
  onlineUsers: OnlineUserItem[];
  durationSummary: PresenceDurationSummary;
}

const CLIENT_ID_STORAGE_KEY = "controlhub.presence.client-id.v1";
const SAFE_CLIENT_ID_RE = /^[A-Za-z0-9._:-]{8,64}$/;
let memoryFallbackClientId: string | null = null;

function generateTabClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `tab-${crypto.randomUUID()}`;
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `tab-${Date.now().toString(36)}-${randomPart}`;
}

export function getOrCreatePresenceClientId(): string {
  if (typeof window !== "undefined") {
    try {
      const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
      if (existing && SAFE_CLIENT_ID_RE.test(existing)) {
        return existing;
      }
      const created = generateTabClientId();
      window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
      return created;
    } catch {
      // Fallback to in-memory tab ID if sessionStorage is restricted.
    }
  }
  if (!memoryFallbackClientId) {
    memoryFallbackClientId = generateTabClientId();
  }
  return memoryFallbackClientId;
}

export function detectPresenceOsLabel(): string {
  if (typeof navigator === "undefined") return "Web";
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const raw =
    `${nav.userAgentData?.platform ?? ""} ${nav.platform ?? ""} ${nav.userAgent ?? ""}`.toLowerCase();
  if (/iphone|ipad|ipod/.test(raw)) return "iOS";
  if (/android/.test(raw)) return "Android";
  if (/mac|darwin/.test(raw)) return "macOS";
  if (/win/.test(raw)) return "Windows";
  if (/linux|x11|cros/.test(raw)) return "Linux";
  return "Web";
}

export function sendPresenceHeartbeat(
  input: PresenceHeartbeatRequest,
  options?: { signal?: AbortSignal },
): Promise<PresenceHeartbeatResponse> {
  return apiClient<PresenceHeartbeatResponse>("/presence/heartbeat", {
    method: "POST",
    body: JSON.stringify({
      clientId: input.clientId,
      ...(input.osLabel ? { osLabel: input.osLabel } : {}),
    }),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function getPresence(
  range: PresenceRange = "today",
  options?: { signal?: AbortSignal },
): Promise<PresenceResponse> {
  const params = new URLSearchParams({ range });
  return apiClient<PresenceResponse>(`/presence?${params.toString()}`, {
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
