# Release Notes

## 0.2.3

- Added OpenAI-compatible `/v1/chat/completions` streaming support and OpenAI-style client/upstream error responses for the local proxy.
- Updated `setup` so missing xAI credentials start the interactive OAuth login flow, while existing credentials skip auth.
- Added a GitHub Actions publish workflow for release-triggered npm publishing with version checks and Trusted Publishing-compatible permissions.

## 0.2.2

- Changed the default OAuth read/write path to the shared xAI OIDC store at `~/.grok/auth.json`.
- Kept `CODEX_XAI_OAUTH_AUTH_FILE` as an explicit package-format override and `~/.config/codex-xai-oauth/auth.json` as a legacy fallback.
- Updated README, MCP login instructions, and bundled skills to explain that `~/.grok/auth.json` is a shared xAI OIDC auth store, not a requirement to use a specific Grok CLI build.

## 0.2.1

- Added dedicated built-in skills for every README-listed MCP tool: `xai_status`, `xai_login_instructions`, `xai_generate_text`, `xai_web_search`, `xai_x_search`, `xai_image_generate`, `xai_tts`, and `xai_video_generate`.
- Narrowed `xai-grok` to an umbrella skill for plugin overview, setup orientation, and multi-tool requests so specific `xai_*` skills can load only when needed.
- Updated README skill documentation to match the plugin surface promised by the MCP tool list.
