import { deepStrictEqual, strictEqual } from "node:assert";
import { afterEach, describe, test } from "node:test";
import { startOpenAiCompatServer } from "../src/openai-compat/server.js";
import { writeStoredAuth } from "../src/xai/index.js";
import {
  authFixture,
  cleanupEnv,
  getJson,
  postJson,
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
});
