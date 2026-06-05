import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PACKAGE_VERSION } from "../version.js";
import { xaiBaseUrl } from "../xai/constants.js";
import {
  authPath,
  credentialStatus,
  defaultAuthPath,
  grokAuthPath,
  xaiImageGenerate,
  xaiImageGenerateWithArtifacts,
  xaiResponses,
  xaiTts,
  xaiVideoGenerate,
} from "../xai/index.js";

const reasoningSchema = z.enum(["low", "medium", "high"]).optional();
const toolNames = [
  "xai_generate_text",
  "xai_image_generate",
  "xai_login_instructions",
  "xai_status",
  "xai_tts",
  "xai_video_generate",
  "xai_web_search",
  "xai_x_search",
] as const;

function textJson(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

export function createXaiMcpServer(): {
  readonly server: McpServer;
  readonly toolNames: readonly string[];
} {
  const server = new McpServer({
    name: "codex-xai-oauth",
    version: PACKAGE_VERSION,
  });

  server.registerTool(
    "xai_status",
    {
      title: "xAI Credential Status",
      description: "Report xAI OAuth/API-key status without exposing secrets.",
      inputSchema: z.object({}),
    },
    async () => textJson(await credentialStatus()),
  );

  server.registerTool(
    "xai_login_instructions",
    {
      title: "xAI Login Instructions",
      description: "Return local commands for configuring xAI credentials.",
      inputSchema: z.object({}),
    },
    async () =>
      textJson({
        auth_file: authPath(),
        grok_auth_file: grokAuthPath(),
        legacy_auth_file: defaultAuthPath(),
        shared_auth_store: "~/.grok/auth.json",
        base_url: xaiBaseUrl(),
        browser_login: "codex-xai-oauth login",
        device_login: "codex-xai-oauth login --device",
        status: "codex-xai-oauth status",
        doctor: "codex-xai-oauth doctor",
        api_key: "Set XAI_API_KEY in the environment.",
        credential_precedence: [
          "CODEX_XAI_OAUTH_AUTH_FILE",
          "~/.grok/auth.json",
          "~/.config/codex-xai-oauth/auth.json",
          "XAI_API_KEY",
          "Codex model provider experimental_bearer_token",
        ],
        note: "Default OAuth login writes a shared xAI OIDC entry to ~/.grok/auth.json; this is a shared auth store, not a requirement to use a specific Grok CLI build.",
      }),
  );

  registerGenerationTools(server);
  return { server, toolNames };
}

function registerGenerationTools(server: McpServer): void {
  server.registerTool(
    "xai_generate_text",
    {
      title: "Generate Text with Grok",
      description: "Call xAI Responses API with a Grok model.",
      inputSchema: z.object({
        prompt: z.string().min(1),
        model: z.string().optional(),
        reasoning_effort: reasoningSchema,
      }),
    },
    async ({ prompt, model, reasoning_effort }) =>
      textJson(
        await xaiResponses({
          prompt,
          ...(model ? { model } : {}),
          ...(reasoning_effort ? { reasoningEffort: reasoning_effort } : {}),
        }),
      ),
  );

  server.registerTool(
    "xai_web_search",
    {
      title: "Search Web with Grok",
      description: "Use xAI Responses API with server-side web_search.",
      inputSchema: z.object({
        prompt: z.string().min(1),
        model: z.string().optional(),
      }),
    },
    async ({ prompt, model }) =>
      textJson(
        await xaiResponses({
          prompt,
          ...(model ? { model } : {}),
          tools: [{ type: "web_search" }],
        }),
      ),
  );

  registerMediaTools(server);
}

function registerMediaTools(server: McpServer): void {
  server.registerTool(
    "xai_image_generate",
    {
      title: "Generate Image with Grok Imagine",
      description: "Generate images through xAI /images/generations.",
      inputSchema: z.object({
        prompt: z.string().min(1),
        model: z.string().optional(),
        n: z.number().int().min(1).max(10).optional(),
        resolution: z.enum(["1k", "2k"]).optional(),
        response_format: z.enum(["url", "b64_json"]).optional(),
        size: z.string().optional(),
        artifact_dir: z.string().optional(),
      }),
    },
    async ({
      prompt,
      model,
      n,
      resolution,
      response_format,
      size,
      artifact_dir,
    }) => {
      const args = {
        prompt,
        ...(model ? { model } : {}),
        ...(n ? { n } : {}),
        ...(resolution ? { resolution } : {}),
        ...(response_format ? { response_format } : {}),
        ...(size ? { size } : {}),
      };
      return textJson(
        artifact_dir
          ? await xaiImageGenerateWithArtifacts({
              ...args,
              artifactDir: artifact_dir,
            })
          : await xaiImageGenerate(args),
      );
    },
  );

  server.registerTool(
    "xai_tts",
    {
      title: "Generate Speech with xAI",
      description: "Generate speech audio and return base64.",
      inputSchema: z.object({
        input: z.string().min(1),
        voice_id: z.string().optional(),
        language: z.string().optional(),
        codec: z.string().optional(),
      }),
    },
    async ({ input, voice_id, language, codec }) => {
      const audio = await xaiTts({
        input,
        ...(voice_id ? { voice_id } : {}),
        ...(language ? { language } : {}),
        ...(codec ? { codec } : {}),
      });
      return textJson({
        content_type: audio.contentType,
        audio_base64: audio.bytes.toString("base64"),
      });
    },
  );

  server.registerTool(
    "xai_video_generate",
    {
      title: "Generate Video with Grok Imagine",
      description: "Generate video through xAI /videos/generations.",
      inputSchema: z.object({
        prompt: z.string().min(1),
        image_url: z.string().url().optional(),
        reference_image_urls: z.array(z.string().url()).max(7).optional(),
      }),
    },
    async ({ prompt, image_url, reference_image_urls }) =>
      textJson(
        await xaiVideoGenerate({
          prompt,
          ...(image_url ? { image_url } : {}),
          ...(reference_image_urls ? { reference_image_urls } : {}),
        }),
      ),
  );

  server.registerTool(
    "xai_x_search",
    {
      title: "Search X with Grok",
      description: "Use xAI Responses API with server-side x_search.",
      inputSchema: z.object({
        prompt: z.string().min(1),
        allowed_x_handles: z.array(z.string()).max(10).optional(),
        excluded_x_handles: z.array(z.string()).max(10).optional(),
      }),
    },
    async ({ prompt, allowed_x_handles, excluded_x_handles }) => {
      if (allowed_x_handles && excluded_x_handles) {
        throw new Error(
          "Use allowed_x_handles or excluded_x_handles, not both.",
        );
      }
      return textJson(
        await xaiResponses({
          prompt,
          tools: [
            {
              type: "x_search",
              ...(allowed_x_handles ? { allowed_x_handles } : {}),
              ...(excluded_x_handles ? { excluded_x_handles } : {}),
            },
          ],
        }),
      );
    },
  );
}

export async function runStdioServer(): Promise<void> {
  const { server } = createXaiMcpServer();
  await server.connect(new StdioServerTransport());
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await runStdioServer();
}
