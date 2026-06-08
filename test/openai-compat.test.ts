import { deepStrictEqual, strictEqual } from "node:assert";
import { afterEach, describe, test } from "node:test";
import { startOpenAiCompatServer } from "../src/openai-compat/server.js";
import { writeStoredAuth } from "../src/xai/index.js";
import {
  authFixture,
  cleanupEnv,
  getJson,
  postJson,
  postText,
  record,
  useTempAuthFile,
} from "./helpers.js";

afterEach(cleanupEnv);

describe("OpenAI-compatible proxy", () => {
  test("Given CLIProxy chat completion request When proxied Then response is OpenAI-compatible", async () => {
    useTempAuthFile();
    writeStoredAuth(authFixture());
    let upstreamAuthorization = "";
    globalThis.fetch = async (url) => {
      if (url instanceof Request) {
        upstreamAuthorization = url.headers.get("authorization") ?? "";
      }
      return new Response(JSON.stringify({ output_text: "ok" }), {
        headers: { "content-type": "application/json" },
      });
    };
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await postJson(`${compat.baseUrl}/chat/completions`, {
        model: "grok-4.3",
        messages: [{ role: "user", content: "hello" }],
      });
      const json = record(response.json);
      const choices = json["choices"];
      if (!Array.isArray(choices)) {
        throw new Error("expected choices array");
      }
      const choice = record(choices[0]);
      const message = record(choice["message"]);

      strictEqual(response.status, 200);
      strictEqual(upstreamAuthorization, "Bearer oauth-access");
      strictEqual(message["content"], "ok");
    } finally {
      await compat.close();
    }
  });

  test("Given streaming chat completion request When proxied Then response is OpenAI SSE", async () => {
    useTempAuthFile();
    writeStoredAuth(authFixture());
    let upstreamAuthorization = "";
    globalThis.fetch = async (url) => {
      if (url instanceof Request) {
        upstreamAuthorization = url.headers.get("authorization") ?? "";
      }
      return new Response(JSON.stringify({ output_text: "stream ok" }), {
        headers: { "content-type": "application/json" },
      });
    };
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await postText(
        `${compat.baseUrl}/chat/completions`,
        JSON.stringify({
          model: "grok-4.3",
          stream: true,
          messages: [{ role: "user", content: "hello" }],
        }),
      );

      strictEqual(response.status, 200);
      strictEqual(response.headers["content-type"], "text/event-stream");
      strictEqual(upstreamAuthorization, "Bearer oauth-access");
      strictEqual(response.text.includes("chat.completion.chunk"), true);
      strictEqual(response.text.includes("stream ok"), true);
      strictEqual(response.text.endsWith("data: [DONE]\n\n"), true);
    } finally {
      await compat.close();
    }
  });

  test("Given malformed JSON body When proxied Then request is rejected as client error", async () => {
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await postText(
        `${compat.baseUrl}/chat/completions`,
        "{bad json",
      );
      const json = record(JSON.parse(response.text));
      const error = record(json["error"]);

      strictEqual(response.status, 400);
      strictEqual(error["message"], "Malformed JSON body");
    } finally {
      await compat.close();
    }
  });

  test("Given upstream auth error When proxied Then status and message are preserved", async () => {
    useTempAuthFile();
    writeStoredAuth(authFixture());
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: "token expired" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await postJson(`${compat.baseUrl}/chat/completions`, {
        model: "grok-4.3",
        messages: [{ role: "user", content: "hello" }],
      });
      const json = record(response.json);
      const error = record(json["error"]);

      strictEqual(response.status, 401);
      strictEqual(error["message"], "token expired");
      strictEqual(
        JSON.stringify(response.json).includes("oauth-access"),
        false,
      );
    } finally {
      await compat.close();
    }
  });

  test("Given model list request When proxied Then Grok models are listed", async () => {
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await getJson(`${compat.baseUrl}/models`);
      const json = record(response.json);
      const data = json["data"];
      if (!Array.isArray(data)) {
        throw new Error("expected model data array");
      }

      strictEqual(response.status, 200);
      deepStrictEqual(
        data.map((model) => record(model)["id"]),
        ["grok-4.3", "grok-imagine-image"],
      );
    } finally {
      await compat.close();
    }
  });

  test("Given image options When proxied Then all supported fields reach xAI", async () => {
    useTempAuthFile();
    writeStoredAuth(authFixture());
    let upstreamBody: Record<string, unknown> | undefined;
    globalThis.fetch = async (url) => {
      if (url instanceof Request) {
        upstreamBody = record(await url.json());
      }
      return new Response(JSON.stringify({ data: [{ url: "image-url" }] }), {
        headers: { "content-type": "application/json" },
      });
    };
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await postJson(
        `http://127.0.0.1:${compat.port}/images/generations`,
        {
          model: "grok-imagine-image",
          prompt: "a proxy option test",
          n: 2,
          size: "1024x1024",
          resolution: "2k",
          response_format: "b64_json",
        },
      );

      strictEqual(response.status, 200);
      deepStrictEqual(upstreamBody, {
        model: "grok-imagine-image",
        prompt: "a proxy option test",
        n: 2,
        response_format: "b64_json",
        resolution: "2k",
        size: "1024x1024",
      });
    } finally {
      await compat.close();
    }
  });

  test("Given invalid image options When proxied Then request is rejected before upstream", async () => {
    useTempAuthFile();
    writeStoredAuth(authFixture());
    let upstreamCallCount = 0;
    globalThis.fetch = async () => {
      upstreamCallCount += 1;
      return new Response(JSON.stringify({ data: [] }), {
        headers: { "content-type": "application/json" },
      });
    };
    const compat = await startOpenAiCompatServer({ port: 0 });
    try {
      const response = await postJson(`${compat.baseUrl}/images/generations`, {
        prompt: "invalid options",
        n: 11,
        resolution: "4k",
        response_format: "json",
      });
      const json = record(response.json);
      const error = record(json["error"]);

      strictEqual(response.status, 400);
      strictEqual(upstreamCallCount, 0);
      strictEqual(
        error["message"],
        "n must be an integer from 1 to 10; resolution must be one of: 1k, 2k; response_format must be one of: url, b64_json",
      );
    } finally {
      await compat.close();
    }
  });
});
