import {
  isWalkthroughGuideId,
  type WalkthroughGuideId,
} from "@/components/walkthrough/walkthrough-registry";
import type {
  AiCustomApiConfig,
  AiCustomPreset,
  AiCustomProviderKind,
} from "@/lib/ai-assistant-prefs";
import { ApiError, apiClient } from "@/services/api-client";

export interface CustomLlmPresetInfo {
  readonly id: AiCustomPreset;
  readonly provider: AiCustomProviderKind;
  readonly baseUrl: string;
  readonly defaultModel: string;
  readonly requiresKey: boolean;
}

export const CUSTOM_LLM_PRESETS: readonly CustomLlmPresetInfo[] = [
  {
    id: "openai",
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    requiresKey: true,
  },
  {
    id: "deepseek",
    provider: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    requiresKey: true,
  },
  {
    id: "anthropic",
    provider: "anthropic",
    baseUrl: "https://api.anthropic.com",
    defaultModel: "claude-3-5-sonnet-latest",
    requiresKey: true,
  },
  {
    id: "openrouter",
    provider: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    requiresKey: true,
  },
  {
    id: "ollama",
    provider: "openai",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen2.5-coder:7b",
    requiresKey: false,
  },
  {
    id: "custom",
    provider: "openai",
    baseUrl: "",
    defaultModel: "",
    requiresKey: true,
  },
] as const;

export interface CustomChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CustomChatResponse {
  content: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
}

export type CustomLlmErrorCode =
  | "missing_config"
  | "cors_or_network"
  | "ai_proxy_ssrf_blocked"
  | "ai_proxy_auth_failed"
  | "ai_proxy_upstream_error"
  | "validation_failed"
  | "upstream_error";

export class CustomLlmClientError extends Error {
  readonly code: CustomLlmErrorCode;
  readonly status?: number;
  constructor(code: CustomLlmErrorCode, message?: string, status?: number) {
    super(message ?? code);
    this.name = "CustomLlmClientError";
    this.code = code;
    this.status = status;
  }
}

export function extractEndpointOrigin(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.origin === "null") return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isCustomApiKeyRequired(config: AiCustomApiConfig): boolean {
  if (config.useServerProxy) return true;
  const preset = CUSTOM_LLM_PRESETS.find((p) => p.id === config.preset);
  return preset ? preset.requiresKey : true;
}

export function isCustomApiConfigReady(config: AiCustomApiConfig): boolean {
  const baseUrlOk = config.baseUrl.trim().length > 0;
  const modelOk = config.model.trim().length > 0;
  const keyRequired = isCustomApiKeyRequired(config);
  const keyOk = !keyRequired || config.apiKey.trim().length > 0;
  return baseUrlOk && modelOk && keyOk;
}

function normalizeProxyError(error: unknown): CustomLlmClientError {
  if (error instanceof CustomLlmClientError) return error;
  if (error instanceof ApiError) {
    if (
      error.code === "ai_proxy_ssrf_blocked" ||
      error.code === "ai_proxy_auth_failed" ||
      error.code === "ai_proxy_upstream_error" ||
      error.code === "validation_failed"
    ) {
      return new CustomLlmClientError(error.code, error.message, error.status);
    }
    return new CustomLlmClientError(
      "ai_proxy_upstream_error",
      error.message,
      error.status,
    );
  }
  return new CustomLlmClientError("cors_or_network");
}

function resolveOpenAiEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

function resolveAnthropicEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (clean.endsWith("/messages")) return clean;
  if (clean.endsWith("/v1")) return `${clean}/messages`;
  return `${clean}/v1/messages`;
}

export async function sendCustomLlmChat(
  config: AiCustomApiConfig,
  messages: CustomChatMessage[],
  options?: {
    signal?: AbortSignal;
    temperature?: number;
    maxTokens?: number;
    fetchImpl?: typeof fetch;
  },
): Promise<CustomChatResponse> {
  if (!isCustomApiConfigReady(config)) {
    throw new CustomLlmClientError("missing_config");
  }

  const temperature = options?.temperature ?? 0.3;
  const maxTokens = options?.maxTokens ?? 2048;

  if (config.useServerProxy) {
    try {
      return await apiClient<CustomChatResponse>("/ai-assistant/proxy/chat", {
        method: "POST",
        body: JSON.stringify({
          provider: config.provider,
          baseUrl: config.baseUrl.trim(),
          apiKey: config.apiKey.trim(),
          model: config.model.trim(),
          messages,
          temperature,
          maxTokens,
        }),
        ...(options?.signal ? { signal: options.signal } : {}),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }
      throw normalizeProxyError(error);
    }
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  let response: Response;
  try {
    if (config.provider === "anthropic") {
      const systemPrompt = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const nonSystem = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: m.content }));
      response = await fetchFn(resolveAnthropicEndpoint(config.baseUrl), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey.trim(),
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: config.model.trim(),
          max_tokens: maxTokens,
          temperature,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: nonSystem,
        }),
        signal: options?.signal,
      });
    } else {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (config.apiKey.trim()) {
        headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      }
      response = await fetchFn(resolveOpenAiEndpoint(config.baseUrl), {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: config.model.trim(),
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
        signal: options?.signal,
      });
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new CustomLlmClientError("cors_or_network");
  }

  if (response.status === 401 || response.status === 403) {
    throw new CustomLlmClientError(
      "ai_proxy_auth_failed",
      undefined,
      response.status,
    );
  }
  if (!response.ok) {
    throw new CustomLlmClientError(
      "upstream_error",
      `HTTP ${response.status}`,
      response.status,
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  if (config.provider === "anthropic") {
    const blocks = Array.isArray(data.content) ? data.content : [];
    const text = blocks
      .map((b) =>
        b && typeof b === "object" && (b as { type?: unknown }).type === "text"
          ? String((b as { text?: unknown }).text ?? "")
          : "",
      )
      .join("")
      .trim();
    return {
      content: text,
      model: typeof data.model === "string" ? data.model : config.model.trim(),
    };
  }

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = choices[0] as
    | { message?: { content?: unknown } }
    | undefined;
  const content =
    typeof first?.message?.content === "string"
      ? first.message.content.trim()
      : "";
  return {
    content,
    model: typeof data.model === "string" ? data.model : config.model.trim(),
  };
}

export async function testCustomLlmConnection(
  config: AiCustomApiConfig,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<
  | { ok: true; model: string; latencyMs: number }
  | { ok: false; errorCode: CustomLlmErrorCode }
> {
  const startedAt = Date.now();
  try {
    const res = await sendCustomLlmChat(
      config,
      [{ role: "user", content: "Reply with OK." }],
      {
        signal: options?.signal,
        fetchImpl: options?.fetchImpl,
        temperature: 0,
        maxTokens: 16,
      },
    );
    return {
      ok: true,
      model: res.model || config.model,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  } catch (error) {
    if (error instanceof CustomLlmClientError) {
      return { ok: false, errorCode: error.code };
    }
    return { ok: false, errorCode: "cors_or_network" };
  }
}

export type AssistantActionChip =
  | { type: "walkthrough"; guideId: WalkthroughGuideId; label: string }
  | { type: "navigate"; path: string; label: string };

const ACTION_CHIP_RE = /\[\[(WALKTHROUGH|NAVIGATE):([^|\]]+)\|([^\]]+)\]\]/g;
const SQL_DRAFT_CHIP_RE = /\[\[SQL_DRAFT:([\s\S]+?)\]\]/g;
const MAX_SQL_DRAFT_UTF8_BYTES = 16 * 1024;

function isSafeInternalPath(path: string): boolean {
  const trimmed = path.trim();
  return (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !/[\u0000-\u001f\s\\]/.test(trimmed)
  );
}

export function parseAssistantActionChips(rawContent: string): {
  cleanText: string;
  chips: AssistantActionChip[];
  sqlDrafts: string[];
} {
  const chips: AssistantActionChip[] = [];
  const sqlDrafts: string[] = [];
  const seen = new Set<string>();
  const seenSql = new Set<string>();

  const cleanText = rawContent
    .replace(SQL_DRAFT_CHIP_RE, (_match, rawSql: string) => {
      const sql = rawSql.trim();
      if (
        sql &&
        new TextEncoder().encode(sql).byteLength <= MAX_SQL_DRAFT_UTF8_BYTES &&
        !seenSql.has(sql)
      ) {
        seenSql.add(sql);
        sqlDrafts.push(sql);
      }
      return "";
    })
    .replace(ACTION_CHIP_RE, (_match, rawKind: string, rawTarget: string, rawLabel: string) => {
      const target = rawTarget.trim();
      const label = rawLabel.trim();
      if (!label) return "";
      if (rawKind === "WALKTHROUGH" && isWalkthroughGuideId(target)) {
        const key = `w:${target}`;
        if (!seen.has(key)) {
          seen.add(key);
          chips.push({ type: "walkthrough", guideId: target, label });
        }
        return "";
      }
      if (rawKind === "NAVIGATE" && isSafeInternalPath(target)) {
        const key = `n:${target}`;
        if (!seen.has(key)) {
          seen.add(key);
          chips.push({ type: "navigate", path: target, label });
        }
        return "";
      }
      return "";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanText, chips, sqlDrafts };
}
