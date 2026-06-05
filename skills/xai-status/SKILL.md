---
name: xai_status
description: Use when the user asks to check xAI, Grok, codex-xai-oauth, OAuth, API-key, or credential status without exposing secrets.
---

# xAI Status

Use `xai_status` to check whether xAI credentials are available.

Return a concise status summary. Never print, quote, or expose OAuth tokens, refresh tokens, bearer tokens, or API keys.

CLI equivalent:

```bash
codex-xai-oauth status
```
