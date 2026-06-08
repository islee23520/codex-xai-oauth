import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

const servers: Server[] = [];

export async function cleanupOAuthServers(): Promise<void> {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) {
      await closeServer(server);
    }
  }
}

export async function startBrowserOAuthServer(): Promise<{
  readonly discoveryUrl: string;
  readonly tokenGrantTypes: string[];
}> {
  const tokenGrantTypes: string[] = [];
  const server = createServer(async (request, response) => {
    if (request.url === "/.well-known/openid-configuration") {
      const baseUrl = serverBaseUrl(server);
      json(response, {
        authorization_endpoint: `${baseUrl}/authorize`,
        token_endpoint: `${baseUrl}/token`,
      });
      return;
    }
    if (request.url === "/token") {
      const body = await requestBody(request);
      tokenGrantTypes.push(new URLSearchParams(body).get("grant_type") || "");
      json(response, tokenResponse());
      return;
    }
    json(response, {});
  });
  await listen(server);
  servers.push(server);
  return {
    discoveryUrl: `${serverBaseUrl(server)}/.well-known/openid-configuration`,
    tokenGrantTypes,
  };
}

export async function startDeviceOAuthServer(): Promise<{
  readonly discoveryUrl: string;
  readonly tokenGrantTypes: string[];
}> {
  const tokenGrantTypes: string[] = [];
  const server = createServer(async (request, response) => {
    const baseUrl = serverBaseUrl(server);
    if (request.url === "/.well-known/openid-configuration") {
      json(response, {
        authorization_endpoint: `${baseUrl}/authorize`,
        device_authorization_endpoint: `${baseUrl}/device/code`,
        token_endpoint: `${baseUrl}/token`,
      });
      return;
    }
    if (request.url === "/device/code") {
      json(response, {
        device_code: "device-code",
        user_code: "SETUP-CODE",
        verification_uri: `${baseUrl}/verify`,
        verification_uri_complete: `${baseUrl}/verify?user_code=SETUP-CODE`,
      });
      return;
    }
    if (request.url === "/token") {
      const body = await requestBody(request);
      tokenGrantTypes.push(new URLSearchParams(body).get("grant_type") || "");
      json(response, tokenResponse());
      return;
    }
    json(response, {});
  });
  await listen(server);
  servers.push(server);
  return {
    discoveryUrl: `${serverBaseUrl(server)}/.well-known/openid-configuration`,
    tokenGrantTypes,
  };
}

function tokenResponse(): Record<string, unknown> {
  return {
    access_token: "oauth-access",
    refresh_token: "oauth-refresh",
    expires_in: 3600,
    token_type: "Bearer",
  };
}

function json(response: ServerResponse, value: Record<string, unknown>): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

async function requestBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
}

function serverBaseUrl(server: Server): string {
  const address = server.address();
  if (typeof address !== "object" || !address) {
    throw new Error("expected server address");
  }
  return `http://127.0.0.1:${address.port}`;
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
