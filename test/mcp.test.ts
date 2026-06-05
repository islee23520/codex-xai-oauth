import { deepStrictEqual, equal } from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createXaiMcpServer } from "../src/mcp/server.js";
import { cleanupEnv, record, useTempAuthFile } from "./helpers.js";

describe("Codex xAI MCP server", () => {
  test("Given the server When tools are listed Then image generation is exposed", () => {
    const server = createXaiMcpServer();

    deepStrictEqual(server.toolNames, [
      "xai_generate_text",
      "xai_image_generate",
      "xai_login_instructions",
      "xai_status",
      "xai_tts",
      "xai_video_generate",
      "xai_web_search",
      "xai_x_search",
    ]);
  });

  test("Given the plugin manifest When Codex launches MCP from another cwd Then the server path resolves from the plugin root", () => {
    const manifest = JSON.parse(readFileSync(".mcp.json", "utf8")) as {
      readonly mcpServers?: {
        readonly "xai-grok"?: {
          readonly args?: readonly string[];
          readonly command?: string;
          readonly cwd?: string;
        };
      };
    };
    const server = manifest.mcpServers?.["xai-grok"];

    equal(server?.command, "node");
    deepStrictEqual(server?.args, ["./dist/mcp/server.js"]);
    equal(server?.cwd, ".");
  });

  test("Given login instructions When MCP tool runs Then shared Grok auth setup is explained", async () => {
    const dir = useTempAuthFile();
    delete process.env["CODEX_XAI_OAUTH_AUTH_FILE"];
    process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"] = join(
      dir,
      ".grok",
      "auth.json",
    );
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const { server } = createXaiMcpServer();

    try {
      await Promise.all([
        client.connect(clientTransport),
        server.connect(serverTransport),
      ]);
      const result = await client.callTool({
        name: "xai_login_instructions",
        arguments: {},
      });
      const content = result.content;
      if (!Array.isArray(content)) {
        throw new Error("expected MCP content array");
      }
      const firstContent = record(content[0]);
      const text = firstContent["text"];
      if (typeof text !== "string") {
        throw new Error("expected text content");
      }
      const parsed = record(JSON.parse(text));

      equal(parsed["auth_file"], process.env["CODEX_XAI_OAUTH_GROK_AUTH_FILE"]);
      equal(parsed["shared_auth_store"], "~/.grok/auth.json");
      deepStrictEqual(parsed["credential_precedence"], [
        "CODEX_XAI_OAUTH_AUTH_FILE",
        "~/.grok/auth.json",
        "~/.config/codex-xai-oauth/auth.json",
        "XAI_API_KEY",
        "Codex model provider experimental_bearer_token",
      ]);
    } finally {
      await client.close();
      await server.close();
      cleanupEnv();
    }
  });

  test("Given image generation artifacts When MCP tool runs Then metadata includes local artifact paths", async () => {
    useTempAuthFile();
    process.env["XAI_API_KEY"] = "xai-secret";
    const artifactDir = mkdtempSync(join(tmpdir(), "codex-xai-mcp-artifacts-"));
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const { server } = createXaiMcpServer();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              b64_json: Buffer.from("mcp-image").toString("base64"),
              mime_type: "image/png",
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      );

    try {
      await Promise.all([
        client.connect(clientTransport),
        server.connect(serverTransport),
      ]);
      const result = await client.callTool({
        name: "xai_image_generate",
        arguments: {
          prompt: "mcp artifact test",
          response_format: "b64_json",
          artifact_dir: artifactDir,
        },
      });
      const content = result.content;
      if (!Array.isArray(content)) {
        throw new Error("expected MCP content array");
      }
      const firstContent = record(content[0]);
      const text = firstContent["text"];
      if (typeof text !== "string") {
        throw new Error("expected text content");
      }
      const parsed = record(JSON.parse(text));
      const artifacts = parsed["artifacts"];
      if (!Array.isArray(artifacts)) {
        throw new Error("expected artifacts");
      }
      const artifact = record(artifacts[0]);

      equal(artifact["status"], "saved");
      equal(readFileSync(String(artifact["path"]), "utf8"), "mcp-image");
      equal(existsSync(String(artifact["path"])), true);
    } finally {
      await client.close();
      await server.close();
      rmSync(artifactDir, { force: true, recursive: true });
      cleanupEnv();
    }
  });
});
