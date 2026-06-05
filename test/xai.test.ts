import { deepStrictEqual, strictEqual } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  credentialStatus,
  writeStoredAuth,
  xaiChatCompletions,
  xaiImageGenerate,
  xaiResponses,
} from "../src/xai/index.js";
import { authFixture, cleanupEnv, useTempAuthFile } from "./helpers.js";

afterEach(cleanupEnv);

describe("xAI client", () => {
  test("Given an API key When text is generated Then /responses receives Grok payload", async () => {
    useTempAuthFile();
    process.env["XAI_API_KEY"] = "xai-secret";
    let requestBody = "";
    let authorization = "";
    const fetchMock: typeof fetch = async (url, init) => {
      if (url instanceof Request) {
        requestBody = await url.text();
        authorization = url.headers.get("authorization") ?? "";
      } else {
        requestBody = String(init?.body ?? "");
        authorization = new Headers(init?.headers).get("authorization") ?? "";
      }
      return new Response(JSON.stringify({ output_text: "hello" }), {
        headers: { "content-type": "application/json" },
      });
    };
    globalThis.fetch = fetchMock;

    const result = await xaiResponses({
      prompt: "Say hello",
      reasoningEffort: "high",
    });

    strictEqual(result.text, "hello");
    strictEqual(authorization, "Bearer xai-secret");
    deepStrictEqual(JSON.parse(requestBody), {
      model: "grok-4.3",
      input: [{ role: "user", content: "Say hello" }],
      reasoning: { effort: "high" },
      store: false,
    });
  });

  test("Given OpenAI chat request When forwarded Then xAI Responses output becomes chat completion", async () => {
    useTempAuthFile();
    writeStoredAuth(authFixture());
    let requestBody = "";
    const fetchMock: typeof fetch = async (url) => {
      if (url instanceof Request) {
        requestBody = await url.text();
      }
      return new Response(JSON.stringify({ output_text: "hello from grok" }), {
        headers: { "content-type": "application/json" },
      });
    };
    globalThis.fetch = fetchMock;

    const result = await xaiChatCompletions({
      model: "grok-4.3",
      messages: [{ role: "user", content: "Say hello" }],
    });

    strictEqual(JSON.stringify(result).includes("hello from grok"), true);
    deepStrictEqual(JSON.parse(requestBody), {
      model: "grok-4.3",
      input: [{ role: "user", content: "Say hello" }],
      store: false,
    });
  });

  test("Given an API key When image is generated Then /images/generations payload is sent", async () => {
    useTempAuthFile();
    process.env["XAI_API_KEY"] = "xai-secret";
    let urlSeen = "";
    let requestBody = "";
    const fetchMock: typeof fetch = async (url, init) => {
      if (url instanceof Request) {
        urlSeen = url.url;
        requestBody = await url.text();
      } else {
        urlSeen = String(url);
        requestBody = String(init?.body ?? "");
      }
      return new Response(
        JSON.stringify({ data: [{ url: "https://example.com/image.png" }] }),
        { headers: { "content-type": "application/json" } },
      );
    };
    globalThis.fetch = fetchMock;

    const result = await xaiImageGenerate({
      prompt: "minimal blue dot icon",
      resolution: "2k",
    });

    strictEqual(urlSeen, "https://api.x.ai/v1/images/generations");
    deepStrictEqual(JSON.parse(requestBody), {
      model: "grok-imagine-image",
      prompt: "minimal blue dot icon",
      n: 1,
      response_format: "url",
      resolution: "2k",
    });
    strictEqual(JSON.stringify(result).includes("image.png"), true);
  });

  test("Given corrupt auth JSON When status is checked Then it reports missing credentials", async () => {
    const dir = useTempAuthFile();
    const filePath = join(dir, "auth.json");
    writeFileSync(filePath, "{not-json");

    const status = await credentialStatus();

    strictEqual(status.success, false);
    strictEqual(readFileSync(filePath, "utf8"), "{not-json");
  });

  test("Given Codex model-provider OAuth When text is generated Then the configured provider token is used", async () => {
    const dir = useTempAuthFile();
    const configPath = join(dir, "config.toml");
    process.env["CODEX_XAI_OAUTH_CODEX_CONFIG_FILE"] = configPath;
    writeFileSync(
      configPath,
      [
        'model_provider = "cliproxyapi"',
        "",
        "[model_providers.cliproxyapi]",
        'base_url = "https://cliproxy.linalab.io/v1"',
        'experimental_bearer_token = "codex-oauth-token"',
        'name = "cliproxyapi"',
        'wire_api = "responses"',
        "requires_openai_auth = true",
        "",
      ].join("\n"),
    );
    let authorization = "";
    let urlSeen = "";
    const fetchMock: typeof fetch = async (url) => {
      if (url instanceof Request) {
        urlSeen = url.url;
        authorization = url.headers.get("authorization") ?? "";
      }
      return new Response(JSON.stringify({ output_text: "via codex oauth" }), {
        headers: { "content-type": "application/json" },
      });
    };
    globalThis.fetch = fetchMock;

    const status = await credentialStatus();
    const result = await xaiResponses({ prompt: "Say hello" });

    strictEqual(result.text, "via codex oauth");
    strictEqual(urlSeen, "https://cliproxy.linalab.io/v1/responses");
    strictEqual(authorization, "Bearer codex-oauth-token");
    strictEqual(status.success, true);
    if (!status.success) {
      throw new Error("expected successful xAI status");
    }
    strictEqual(status.credential_source, "codex-model-provider");
    strictEqual(JSON.stringify(status).includes("codex-oauth-token"), false);
  });
});
