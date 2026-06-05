import { createServer, type IncomingMessage, type Server } from "node:http";
import { OPENAI_COMPAT_HOST, OPENAI_COMPAT_PORT } from "../xai/constants.js";
import { isRecord } from "../xai/guards.js";
import {
  xaiChatCompletions,
  xaiImageGenerate,
  xaiResponses,
} from "../xai/index.js";

const MODELS = ["grok-4.3", "grok-imagine-image"] as const;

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
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function modelsResponse(): Response {
  return jsonResponse(200, {
    object: "list",
    data: MODELS.map((id) => ({ id, object: "model", owned_by: "xai" })),
  });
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
    return jsonResponse(200, await xaiChatCompletions(body));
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
    const prompt = body["prompt"];
    if (typeof prompt !== "string") {
      return jsonResponse(400, {
        error: { message: "prompt must be a string" },
      });
    }
    return jsonResponse(
      200,
      await xaiImageGenerate({
        prompt,
        ...(typeof body["model"] === "string" ? { model: body["model"] } : {}),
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
