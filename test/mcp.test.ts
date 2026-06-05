import { deepStrictEqual, equal } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { createXaiMcpServer } from "../src/mcp/server.js";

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
});
