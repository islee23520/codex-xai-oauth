---
name: xai_x_search
description: Use when the user asks to search X, Twitter, posts, handles, or tweets through xAI/Grok server-side x_search.
---

# xAI X Search

Use `xai_x_search` for X/Twitter search through xAI Responses server-side `x_search`.

Preferred MCP call:

```json
{
  "prompt": "Summarize recent posts from @xai",
  "allowed_x_handles": ["xai"]
}
```

Options:

- `prompt`: required X search request.
- `allowed_x_handles`: optional handles to include.
- `excluded_x_handles`: optional handles to exclude.

Do not pass both `allowed_x_handles` and `excluded_x_handles` in the same call.
