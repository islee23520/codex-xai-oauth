---
name: xai_generate_text
description: Use when the user asks to generate, draft, answer, rewrite, summarize, or reason with xAI/Grok text generation through xai_generate_text.
---

# xAI Generate Text

Use `xai_generate_text` for text generation with Grok through xAI Responses.

Preferred MCP call:

```json
{
  "prompt": "Write a concise release note for artifact-backed image generation.",
  "reasoning_effort": "medium"
}
```

Options:

- `prompt`: required user request.
- `model`: optional Grok model.
- `reasoning_effort`: `low`, `medium`, or `high`.

Use `xai_web_search` instead when the user asks for current web information. Use `xai_x_search` instead when the user asks to search X/Twitter.
