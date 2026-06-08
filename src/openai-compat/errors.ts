import type { XaiHttpError } from "../xai/http.js";

export class MalformedJsonError extends Error {
  constructor() {
    super("Malformed JSON body");
  }
}

export function openAiErrorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function upstreamErrorResponse(error: XaiHttpError): Response {
  return openAiErrorResponse(error.status, error.message);
}
