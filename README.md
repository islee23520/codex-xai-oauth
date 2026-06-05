# codex-xai-oauth

Codex plugin that exposes xAI/Grok tools through a local stdio MCP server. It is based on the reusable OAuth and xAI client behavior from `../opencode-xai-oauth`, adapted for Codex plugin packaging instead of OpenCode provider hooks.

## What Works

- `xai_status`
- `xai_login_instructions`
- `xai_generate_text`
- `xai_web_search`
- `xai_x_search`
- `xai_image_generate`
- `xai_tts`
- `xai_video_generate`

`xai_image_generate` calls xAI `/images/generations`. Default model is `grok-imagine-image`, default response format is `url`, and `resolution` supports `1k` or `2k`. Pass `artifact_dir` to save returned URL or `b64_json` images locally and include artifact metadata in the tool result.

## Unofficial / Use At Your Own Risk

This project is not affiliated with or endorsed by xAI. OAuth behavior and media endpoints can change. You are responsible for reviewing and complying with xAI terms, API policies, X policies, account rules, and quota or billing implications before using it.

## Development

```bash
npm install
npm test
npm run typecheck
npm run build
python3 /Users/ilseoblee/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py .
```

## Install / Doctor

From a checkout:

```bash
npm run setup
npm run doctor
```

Via npx:

```bash
npx codex-xai-oauth setup
npx codex-xai-oauth doctor
```

Globally from GitHub:

```bash
npm install -g github:islee23520/codex-xai-oauth
codex-xai-oauth setup
codex-xai-oauth doctor
```

`setup` syncs this package into the local `linalab` Codex marketplace and installs `codex-xai-oauth@linalab`. `doctor` checks the build output, Codex plugin install, MCP registration, and credential status.

## Authentication

Browser OAuth login:

```bash
npx codex-xai-oauth login
```

OAuth device flow for headless environments:

```bash
npx codex-xai-oauth login --device
```

API-key fallback:

```bash
export XAI_API_KEY=xai-...
```

Status:

```bash
npx codex-xai-oauth status
```

Generate an image directly from the NPX CLI:

```bash
npx codex-xai-oauth image --prompt "minimal blue dot icon" --resolution 2k
```

Save generated image payloads to local artifacts:

```bash
npx codex-xai-oauth image --prompt "minimal blue dot icon" --response-format b64_json --artifact-dir .codex-xai-artifacts
```

OAuth credentials are stored at:

```text
~/.config/codex-xai-oauth/auth.json
```

If that file is absent and no custom auth file is configured, the tools also read the Grok CLI OIDC session from:

```text
~/.grok/auth.json
```

Overrides:

- `CODEX_XAI_OAUTH_AUTH_FILE`: custom OAuth auth JSON path.
- `CODEX_XAI_OAUTH_GROK_AUTH_FILE`: custom Grok CLI auth JSON path, mainly for tests or nonstandard installs.
- `XAI_API_KEY`: API-key fallback.
- `XAI_BASE_URL`: custom xAI-compatible base URL.

## OpenAI-Compatible Proxy

After OAuth login, start a local `/v1` proxy backed by the stored xAI OAuth token:

```bash
npx codex-xai-oauth serve-openai --host 127.0.0.1 --port 8787
```

Print a CLIProxyAPIPlus `openai-compatibility` snippet:

```bash
npx codex-xai-oauth cliproxy-config
```

The proxy exposes:

- `/v1/models`
- `/v1/chat/completions`
- `/v1/responses`
- `/v1/images/generations`

`/v1/images/generations` and `/images/generations` forward `prompt`, `model`, `n`, `size`, `resolution`, and `response_format`. Invalid `n`, `resolution`, or `response_format` values return a 400 response before any upstream xAI call.

## Codex Plugin Surface

- `.codex-plugin/plugin.json` declares the plugin metadata, skill bundle, and MCP config.
- `.mcp.json` starts the stdio MCP server from `dist/mcp/server.js`.
- `skills/xai-grok/SKILL.md` tells Codex when to use the tools and how to avoid leaking secrets.

Build before installing or using the MCP server:

```bash
npm run build
```
