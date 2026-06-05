---
name: xai_login_instructions
description: Use when the user asks how to log in, authenticate, configure OAuth, set up XAI_API_KEY, or fix missing xAI/Grok credentials for codex-xai-oauth.
---

# xAI Login Instructions

Use `xai_login_instructions` when the user needs setup commands or auth-file paths.

For OAuth device login:

```bash
codex-xai-oauth login --device
```

For API-key fallback:

```bash
export XAI_API_KEY=xai-...
```

Credential safety:

- Do not expose token material.
- Prefer the local OAuth file when present.
- Mention `XAI_API_KEY` only as an environment variable name, never as a value.
