import type { BridgeEffortLevel } from "@/lib/agent-bridge-client";

export type AiEngineMode = "local-agent" | "custom-api";
export type AiLayoutMode = "docked" | "floating";
export type AiMascotStyle =
  | "bot-default"
  | "dot-capsule"
  | "geo-dots"
  | "shiba"
  | "penguin"
  | "particle-ring"
  | "topbar-only";

export type AiCustomPreset =
  | "openai"
  | "deepseek"
  | "anthropic"
  | "openrouter"
  | "ollama"
  | "custom";

export type AiCustomProviderKind = "openai" | "anthropic";

export interface AiFloatingPosition {
  x: number;
  y: number;
}

export interface AiAssistantPreferences {
  engineMode: AiEngineMode;
  layoutMode: AiLayoutMode;
  mascotStyle: AiMascotStyle;
  floatingPosition: AiFloatingPosition | null;
  codexEphemeral: boolean;
  selectedModel: string;
  selectedEffort: BridgeEffortLevel | "";
}

export interface AiCustomApiConfig {
  preset: AiCustomPreset;
  provider: AiCustomProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  useServerProxy: boolean;
}

export interface SavedAiQueryBinding {
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
}

export interface SavedAiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  status?: "streaming" | "completed" | "failed" | "canceled";
  errorCode?: string;
  queryBinding?: SavedAiQueryBinding | null;
}

export interface AiConversationThread {
  id: string;
  title: string;
  updatedAt: string;
  engineMode: AiEngineMode;
  pagePath: string;
  messages: SavedAiMessage[];
}

export const AI_PREFS_STORAGE_KEY = "controlhub.ai.prefs.v1" as const;
export const AI_CUSTOM_KEY_STORAGE_KEY = "controlhub.ai.custom-key.v1" as const;
export const AI_THREADS_STORAGE_KEY = "controlhub.ai.threads.v1" as const;
export const OPEN_BYOA_SETTINGS_EVENT = "controlhub:open-byoa-settings" as const;

export function deriveOperatorStorageScope(
  identity: { userId?: number; email?: string } | null | undefined,
): string | null {
  if (!identity) return null;
  if (
    typeof identity.userId === "number" &&
    Number.isInteger(identity.userId) &&
    identity.userId > 0
  ) {
    return `uid:${identity.userId}`;
  }
  const email =
    typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
  if (email.length > 0) {
    return `email:${encodeURIComponent(email)}`;
  }
  return null;
}

export function scopedAiPrefsStorageKey(scope: string): string {
  return `${AI_PREFS_STORAGE_KEY}:${scope}`;
}

export function scopedCustomApiConfigStorageKey(scope: string): string {
  return `${AI_CUSTOM_KEY_STORAGE_KEY}:${scope}`;
}

export function scopedAiThreadsStorageKey(scope: string): string {
  return `${AI_THREADS_STORAGE_KEY}:${scope}`;
}

const MAX_SAVED_THREADS = 20;
const MAX_MESSAGES_PER_THREAD = 40;

export const DEFAULT_AI_PREFS: AiAssistantPreferences = {
  engineMode: "local-agent",
  layoutMode: "docked",
  mascotStyle: "bot-default",
  floatingPosition: null,
  codexEphemeral: true,
  selectedModel: "",
  selectedEffort: "",
};

export const DEFAULT_CUSTOM_API_CONFIG: AiCustomApiConfig = {
  preset: "openai",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
  useServerProxy: false,
};

const VALID_MASCOTS = new Set<AiMascotStyle>([
  "bot-default",
  "dot-capsule",
  "geo-dots",
  "shiba",
  "penguin",
  "particle-ring",
  "topbar-only",
]);

const VALID_EFFORTS = new Set<string>(["", "low", "medium", "high", "xhigh"]);
const VALID_PRESETS = new Set<AiCustomPreset>([
  "openai",
  "deepseek",
  "anthropic",
  "openrouter",
  "ollama",
  "custom",
]);

export function loadAiAssistantPrefs(
  scope: string | null = null,
): AiAssistantPreferences {
  if (typeof window === "undefined" || !scope) return DEFAULT_AI_PREFS;
  try {
    const raw = window.localStorage.getItem(scopedAiPrefsStorageKey(scope));
    if (!raw) return DEFAULT_AI_PREFS;
    const parsed = JSON.parse(raw) as Partial<AiAssistantPreferences> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_AI_PREFS;
    const floatingPosition =
      parsed.floatingPosition &&
      typeof parsed.floatingPosition.x === "number" &&
      Number.isFinite(parsed.floatingPosition.x) &&
      typeof parsed.floatingPosition.y === "number" &&
      Number.isFinite(parsed.floatingPosition.y)
        ? { x: parsed.floatingPosition.x, y: parsed.floatingPosition.y }
        : null;
    return {
      engineMode: parsed.engineMode === "custom-api" ? "custom-api" : "local-agent",
      layoutMode: parsed.layoutMode === "floating" ? "floating" : "docked",
      mascotStyle:
        parsed.mascotStyle && VALID_MASCOTS.has(parsed.mascotStyle)
          ? parsed.mascotStyle
          : "bot-default",
      floatingPosition,
      codexEphemeral:
        typeof parsed.codexEphemeral === "boolean" ? parsed.codexEphemeral : true,
      selectedModel:
        typeof parsed.selectedModel === "string" ? parsed.selectedModel : "",
      selectedEffort:
        typeof parsed.selectedEffort === "string" &&
        VALID_EFFORTS.has(parsed.selectedEffort)
          ? (parsed.selectedEffort as BridgeEffortLevel | "")
          : "",
    };
  } catch {
    return DEFAULT_AI_PREFS;
  }
}

export function saveAiAssistantPrefs(
  prefs: AiAssistantPreferences,
  scope: string | null = null,
): void {
  if (typeof window === "undefined" || !scope) return;
  try {
    window.localStorage.setItem(
      scopedAiPrefsStorageKey(scope),
      JSON.stringify(prefs),
    );
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

export function loadCustomApiConfig(
  scope: string | null = null,
): AiCustomApiConfig {
  if (typeof window === "undefined" || !scope) return DEFAULT_CUSTOM_API_CONFIG;
  try {
    const raw = window.localStorage.getItem(
      scopedCustomApiConfigStorageKey(scope),
    );
    if (!raw) return DEFAULT_CUSTOM_API_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AiCustomApiConfig> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_CUSTOM_API_CONFIG;
    return {
      preset:
        parsed.preset && VALID_PRESETS.has(parsed.preset)
          ? parsed.preset
          : "openai",
      provider: parsed.provider === "anthropic" ? "anthropic" : "openai",
      baseUrl:
        typeof parsed.baseUrl === "string"
          ? parsed.baseUrl
          : DEFAULT_CUSTOM_API_CONFIG.baseUrl,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model:
        typeof parsed.model === "string"
          ? parsed.model
          : DEFAULT_CUSTOM_API_CONFIG.model,
      useServerProxy: Boolean(parsed.useServerProxy),
    };
  } catch {
    return DEFAULT_CUSTOM_API_CONFIG;
  }
}

export function saveCustomApiConfig(
  config: AiCustomApiConfig,
  scope: string | null = null,
): void {
  if (typeof window === "undefined" || !scope) return;
  try {
    window.localStorage.setItem(
      scopedCustomApiConfigStorageKey(scope),
      JSON.stringify(config),
    );
  } catch {
    // Ignore storage failures.
  }
}

function sanitizeSavedQueryBinding(raw: unknown): SavedAiQueryBinding | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<SavedAiQueryBinding>;
  if (
    typeof candidate.targetId !== "number" ||
    !Number.isSafeInteger(candidate.targetId) ||
    candidate.targetId <= 0
  ) {
    return null;
  }
  return {
    targetId: candidate.targetId,
    ...(typeof candidate.engine === "string" || candidate.engine === null
      ? { engine: candidate.engine }
      : {}),
    ...(typeof candidate.database === "string" || candidate.database === null
      ? { database: candidate.database }
      : {}),
    ...(typeof candidate.schema === "string" || candidate.schema === null
      ? { schema: candidate.schema }
      : {}),
  };
}

export function loadAiConversationThreads(
  scope: string | null = null,
): AiConversationThread[] {
  if (typeof window === "undefined" || !scope) return [];
  try {
    const raw = window.localStorage.getItem(scopedAiThreadsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AiConversationThread =>
          Boolean(
            item &&
              typeof item === "object" &&
              typeof item.id === "string" &&
              typeof item.title === "string" &&
              Array.isArray(item.messages),
          ),
      )
      .slice(0, MAX_SAVED_THREADS)
      .map((thread) => ({
        ...thread,
        messages: thread.messages.map((msg) =>
          "queryBinding" in msg && msg.queryBinding !== undefined
            ? {
                ...msg,
                queryBinding:
                  msg.queryBinding === null
                    ? null
                    : sanitizeSavedQueryBinding(msg.queryBinding),
              }
            : msg,
        ),
      }));
  } catch {
    return [];
  }
}

export function saveAiConversationThreads(
  threads: AiConversationThread[],
  scope: string | null = null,
): void {
  if (typeof window === "undefined" || !scope) return;
  try {
    const bounded = threads.slice(0, MAX_SAVED_THREADS).map((thread) => ({
      ...thread,
      messages: thread.messages.slice(-MAX_MESSAGES_PER_THREAD),
    }));
    window.localStorage.setItem(
      scopedAiThreadsStorageKey(scope),
      JSON.stringify(bounded),
    );
  } catch {
    // Ignore storage failures.
  }
}
