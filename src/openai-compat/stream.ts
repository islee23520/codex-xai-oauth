import { isRecord } from "../xai/guards.js";

export function sseResponse(value: Record<string, unknown>): Response {
  const model =
    typeof value["model"] === "string" ? value["model"] : "grok-4.3";
  const choices = value["choices"];
  const firstChoice = Array.isArray(choices) ? choices[0] : undefined;
  const message = isRecord(firstChoice) ? firstChoice["message"] : undefined;
  const content =
    isRecord(message) && typeof message["content"] === "string"
      ? message["content"]
      : "";
  const created =
    typeof value["created"] === "number"
      ? value["created"]
      : Math.floor(Date.now() / 1000);
  const id =
    typeof value["id"] === "string" ? value["id"] : `chatcmpl-${Date.now()}`;
  const chunks = [
    {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [
        { index: 0, delta: { role: "assistant" }, finish_reason: null },
      ],
    },
    {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
    },
    {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    },
  ];
  const body = `${chunks
    .map((chunk) => `data: ${JSON.stringify(chunk)}`)
    .join("\n\n")}\n\ndata: [DONE]\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    },
  });
}
