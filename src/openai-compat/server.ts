import { createServer, type IncomingMessage, type Server } from "node:http";
import { type ZodIssue, z } from "zod";
import { OPENAI_COMPAT_HOST, OPENAI_COMPAT_PORT } from "../xai/constants.js";
import { isRecord } from "../xai/guards.js";
import { XaiHttpError } from "../xai/http.js";
import {
  xaiChatCompletions,
  xaiImageGenerate,
  xaiResponses,
} from "../xai/index.js";
import type { OpenAiChatCompletionRequest } from "../xai/types.js";
import {
  MalformedJsonError,
  openAiErrorResponse,
  upstreamErrorResponse,
} from "./errors.js";
import { sseResponse } from "./stream.js";

const MODELS = ["grok-4.3", "grok-imagine-image"] as const;
const CHAT_COMPLETION_REQUEST = z.object({
  messages: z.array(
    z.object({
      content: z.unknown().optional(),
      role: z.string(),
    }),
  ),
  model: z.string().optional(),
  stream: z.boolean().optional(),
});
const IMAGE_GENERATION_REQUEST = z.object({
  model: z.string().optional(),
  prompt: z.string(),
  n: z.number().int().min(1).max(10).optional(),
  size: z.string().optional(),
  resolution: z.enum(["1k", "2k"]).optional(),
  response_format: z.enum(["url", "b64_json"]).optional(),
});

export type CompatServer = {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
  readonly port: number;
};

function jsonResponse(status: number, value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  if (chunks.length === 0) {
    return {};
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new MalformedJsonError();
    }
    throw error;
  }
}

function modelsResponse(): Response {
  return jsonResponse(200, {
    object: "list",
    data: MODELS.map((id) => ({ id, object: "model", owned_by: "xai" })),
  });
}

function imageGenerationErrorMessage(issues: readonly ZodIssue[]): string {
  return issues.map(imageGenerationIssueMessage).join("; ");
}

function imageGenerationIssueMessage(issue: ZodIssue): string {
  const field = issue.path[0];
  if (field === "n") {
    return "n must be an integer from 1 to 10";
  }
  if (field === "resolution") {
    return "resolution must be one of: 1k, 2k";
  }
  if (field === "response_format") {
    return "response_format must be one of: url, b64_json";
  }
  if (field === "prompt") {
    return "prompt must be a string";
  }
  if (field === "model") {
    return "model must be a string";
  }
  if (field === "size") {
    return "size must be a string";
  }
  return issue.message;
}

async function handleOpenAiRequest(
  path: string,
  body: unknown,
): Promise<Response> {
  if (path === "/v1/models" || path === "/models") {
    return modelsResponse();
  }
  if (!isRecord(body)) {
    return jsonResponse(400, {
      error: { message: "JSON body must be an object" },
    });
  }
  if (path === "/v1/chat/completions" || path === "/chat/completions") {
    const parsed = CHAT_COMPLETION_REQUEST.safeParse(body);
    if (!parsed.success) {
      return jsonResponse(400, {
        error: { message: "messages must be an array" },
      });
    }
    const request: OpenAiChatCompletionRequest = {
      messages: parsed.data.messages,
      ...(parsed.data.model !== undefined ? { model: parsed.data.model } : {}),
      ...(parsed.data.stream !== undefined
        ? { stream: parsed.data.stream }
        : {}),
    };
    const completion = await xaiChatCompletions(request);
    return parsed.data.stream
      ? sseResponse(completion)
      : jsonResponse(200, completion);
  }
  if (path === "/v1/responses" || path === "/responses") {
    const input = body["input"];
    const prompt =
      typeof input === "string" ? input : JSON.stringify(input ?? "");
    return jsonResponse(
      200,
      await xaiResponses({
        prompt,
        ...(typeof body["model"] === "string" ? { model: body["model"] } : {}),
      }),
    );
  }
  if (path === "/v1/images/generations" || path === "/images/generations") {
    const parsed = IMAGE_GENERATION_REQUEST.safeParse(body);
    if (!parsed.success) {
      return jsonResponse(400, {
        error: { message: imageGenerationErrorMessage(parsed.error.issues) },
      });
    }
    const request = parsed.data;
    return jsonResponse(
      200,
      await xaiImageGenerate({
        prompt: request.prompt,
        ...(request.model !== undefined ? { model: request.model } : {}),
        ...(request.n !== undefined ? { n: request.n } : {}),
        ...(request.size !== undefined ? { size: request.size } : {}),
        ...(request.resolution !== undefined
          ? { resolution: request.resolution }
          : {}),
        ...(request.response_format !== undefined
          ? { response_format: request.response_format }
          : {}),
      }),
    );
  }
  return jsonResponse(404, { error: { message: `unsupported path: ${path}` } });
}

export async function startOpenAiCompatServer(
  options: { readonly host?: string; readonly port?: number } = {},
): Promise<CompatServer> {
  const host = options.host || OPENAI_COMPAT_HOST;
  const server = createServer((request, response) => {
    void (async () => {
      try {
        const url = new URL(request.url || "/", `http://${host}`);
        const body = request.method === "GET" ? {} : await readJson(request);
        const handled = await handleOpenAiRequest(url.pathname, body);
        response.writeHead(handled.status, Object.fromEntries(handled.headers));
        response.end(Buffer.from(await handled.arrayBuffer()));
      } catch (error) {
        if (error instanceof MalformedJsonError) {
          const handled = openAiErrorResponse(400, error.message);
          response.writeHead(400, Object.fromEntries(handled.headers));
          response.end(Buffer.from(await handled.arrayBuffer()));
          return;
        }
        if (error instanceof XaiHttpError) {
          const handled = upstreamErrorResponse(error);
          response.writeHead(
            handled.status,
            Object.fromEntries(handled.headers),
          );
          response.end(Buffer.from(await handled.arrayBuffer()));
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        const handled = jsonResponse(500, { error: { message } });
        response.writeHead(500, Object.fromEntries(handled.headers));
        response.end(Buffer.from(await handled.arrayBuffer()));
      }
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? OPENAI_COMPAT_PORT, host, () => resolve());
  });
  const address = server.address();
  const port =
    typeof address === "object" && address ? address.port : OPENAI_COMPAT_PORT;
  return {
    port,
    baseUrl: `http://${host}:${port}/v1`,
    close: async () => closeServer(server),
  };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
