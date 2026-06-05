import { randomUUID } from "node:crypto";
import { isRecord } from "./guards.js";
import { xaiRequest } from "./http.js";
import {
  artifactImageGenerationResult,
  type ImageArtifactGenerationResult,
} from "./image-artifacts.js";

export async function xaiImageGenerate(args: {
  readonly model?: string;
  readonly n?: number;
  readonly prompt: string;
  readonly resolution?: "1k" | "2k";
  readonly response_format?: "url" | "b64_json";
  readonly size?: string;
}): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = {
    model: args.model || "grok-imagine-image",
    prompt: args.prompt,
    n: args.n || 1,
    response_format: args.response_format || "url",
  };
  if (args.resolution) {
    body["resolution"] = args.resolution;
  }
  if (args.size) {
    body["size"] = args.size;
  }
  const response = await xaiRequest("/images/generations", {
    method: "POST",
    body,
  });
  const parsed: unknown = await response.json();
  return isRecord(parsed) ? parsed : {};
}

export async function xaiImageGenerateWithArtifacts(args: {
  readonly artifactDir: string;
  readonly model?: string;
  readonly n?: number;
  readonly prompt: string;
  readonly resolution?: "1k" | "2k";
  readonly response_format?: "url" | "b64_json";
  readonly size?: string;
}): Promise<ImageArtifactGenerationResult> {
  const result = await xaiImageGenerate(args);
  return artifactImageGenerationResult(result, {
    artifactDir: args.artifactDir,
  });
}

export async function xaiTts(args: {
  readonly bit_rate?: number;
  readonly codec?: string;
  readonly format?: string;
  readonly input: string;
  readonly language?: string;
  readonly sample_rate?: number;
  readonly text_normalization?: boolean;
  readonly voice?: string;
  readonly voice_id?: string;
}): Promise<{ readonly bytes: Buffer; readonly contentType: string }> {
  const codec = args.codec || args.format;
  const body: Record<string, unknown> = {
    text: args.input,
    voice_id: args.voice_id || args.voice || "eve",
    language: args.language || "auto",
  };
  if (codec || args.sample_rate || args.bit_rate) {
    body["output_format"] = {
      ...(codec ? { codec } : {}),
      ...(args.sample_rate ? { sample_rate: args.sample_rate } : {}),
      ...(args.bit_rate ? { bit_rate: args.bit_rate } : {}),
    };
  }
  if (typeof args.text_normalization === "boolean") {
    body["text_normalization"] = args.text_normalization;
  }
  const response = await xaiRequest("/tts", { method: "POST", body });
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType:
      response.headers.get("content-type") || `audio/${codec || "mpeg"}`,
  };
}

export async function xaiVideoGenerate(
  args: {
    readonly aspect_ratio?: string;
    readonly duration?: number;
    readonly image_url?: string;
    readonly model?: string;
    readonly prompt: string;
    readonly reference_image_urls?: readonly string[];
    readonly resolution?: "480p" | "720p";
  },
  options: {
    readonly maxWaitMs?: number;
    readonly pollIntervalMs?: number;
  } = {},
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = {
    model: args.model || "grok-imagine-video",
    prompt: args.prompt,
    duration: typeof args.duration === "number" ? args.duration : 8,
    aspect_ratio: args.aspect_ratio || "16:9",
    resolution: args.resolution || "720p",
  };
  if (args.image_url) {
    body["image"] = { url: args.image_url };
  }
  if (args.reference_image_urls && args.reference_image_urls.length > 0) {
    body["reference_images"] = args.reference_image_urls.map((url) => ({
      url,
    }));
  }
  const submit = await xaiRequest("/videos/generations", {
    method: "POST",
    headers: { "x-idempotency-key": randomUUID() },
    body,
  });
  const submitParsed: unknown = await submit.json();
  const submitted = isRecord(submitParsed) ? submitParsed : {};
  const requestId = submitted["request_id"];
  if (typeof requestId !== "string") {
    throw new Error("xAI video submit response did not include request_id");
  }
  return pollVideo(requestId, options);
}

async function pollVideo(
  requestId: string,
  options: { readonly maxWaitMs?: number; readonly pollIntervalMs?: number },
): Promise<Record<string, unknown>> {
  const timeoutMs = options.maxWaitMs || 300_000;
  const intervalMs = options.pollIntervalMs || 5000;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const response = await xaiRequest(
      `/videos/${encodeURIComponent(requestId)}`,
      { method: "GET" },
    );
    const parsed: unknown = await response.json();
    const data = isRecord(parsed) ? parsed : {};
    const status = String(data["status"] || "").toLowerCase();
    if (status === "done") {
      return { request_id: requestId, ...data };
    }
    if (["failed", "expired", "error", "cancelled"].includes(status)) {
      throw new Error(`xAI video generation ${status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`xAI video generation timed out for request_id=${requestId}`);
}
