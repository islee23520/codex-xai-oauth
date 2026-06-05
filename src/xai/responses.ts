import { isRecord } from "./guards.js";
import { xaiRequest } from "./http.js";
import type {
  OpenAiChatCompletionRequest,
  ReasoningEffort,
  XaiResponseResult,
} from "./types.js";

function outputMessages(
  payload: Record<string, unknown>,
): readonly Record<string, unknown>[] {
  const output = payload["output"];
  if (!Array.isArray(output)) {
    return [];
  }
  return output.filter(
    (item): item is Record<string, unknown> =>
      isRecord(item) &&
      item["type"] === "message" &&
      Array.isArray(item["content"]),
  );
}

function responseText(payload: Record<string, unknown>): string {
  const outputText = payload["output_text"];
  if (typeof outputText === "string" && outputText.trim()) {
    return outputText.trim();
  }
  const parts: string[] = [];
  for (const item of outputMessages(payload)) {
    const content = item["content"];
    if (!Array.isArray(content)) {
      continue;
    }
    for (const entry of content) {
      if (!isRecord(entry)) {
        continue;
      }
      const text = entry["text"];
      if (
        (entry["type"] === "output_text" || entry["type"] === "text") &&
        typeof text === "string"
      ) {
        parts.push(text);
      }
    }
  }
  return parts.join("\n\n").trim();
}

function inlineCitations(
  payload: Record<string, unknown>,
): readonly Record<string, unknown>[] {
  const citations: Record<string, unknown>[] = [];
  for (const item of outputMessages(payload)) {
    const content = item["content"];
    if (!Array.isArray(content)) {
      continue;
    }
    for (const entry of content) {
      if (!(isRecord(entry) && Array.isArray(entry["annotations"]))) {
        continue;
      }
      for (const annotation of entry["annotations"]) {
        if (isRecord(annotation) && annotation["type"] === "url_citation") {
          citations.push(annotation);
        }
      }
    }
  }
  return citations;
}

export async function xaiResponses(input: {
  readonly model?: string;
  readonly prompt: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly timeoutMs?: number;
  readonly tools?: readonly Record<string, unknown>[];
}): Promise<XaiResponseResult> {
  const request = {
    method: "POST" as const,
    body: {
      model: input.model || "grok-4.3",
      input: [{ role: "user", content: input.prompt }],
      ...(input.tools && input.tools.length > 0 ? { tools: input.tools } : {}),
      ...(input.reasoningEffort
        ? { reasoning: { effort: input.reasoningEffort } }
        : {}),
      store: false,
    },
    ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}),
  };
  const response = await xaiRequest("/responses", {
    ...request,
  });
  const parsed: unknown = await response.json();
  const payload = isRecord(parsed) ? parsed : {};
  return {
    payload,
    text: responseText(payload),
    citations: payload["citations"] || [],
    inline_citations: inlineCitations(payload),
  };
}

function contentToText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .map((part) => {
      if (!isRecord(part)) {
        return "";
      }
      const text = part["text"];
      return typeof text === "string" ? text : "";
    })
    .filter(Boolean)
    .join("\n");
}

export async function xaiChatCompletions(
  request: OpenAiChatCompletionRequest,
): Promise<Record<string, unknown>> {
  const input = (request.messages || []).map((message) => ({
    role: message.role,
    content: contentToText(message.content),
  }));
  const response = await xaiRequest("/responses", {
    method: "POST",
    body: {
      model: request.model || "grok-4.3",
      input,
      store: false,
    },
  });
  const parsed: unknown = await response.json();
  const payload = isRecord(parsed) ? parsed : {};
  return {
    id: `chatcmpl-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: request.model || "grok-4.3",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: responseText(payload) },
        finish_reason: "stop",
      },
    ],
  };
}
