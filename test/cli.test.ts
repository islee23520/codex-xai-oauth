import { deepStrictEqual, strictEqual } from "node:assert";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import { promisify } from "node:util";
import { cleanupEnv, record, useTempAuthFile } from "./helpers.js";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

afterEach(() => {
  cleanupEnv();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { force: true, recursive: true });
    }
  }
});

describe("CLI", () => {
  test("Given image save artifacts When image command returns url and base64 Then local files are reported", async () => {
    useTempAuthFile();
    process.env["XAI_API_KEY"] = "xai-secret";
    const artifactDir = tempDir("codex-xai-cli-artifacts-");
    const upstreamDir = tempDir("codex-xai-upstream-");
    const fakeServerPath = join(upstreamDir, "fake-xai.mjs");
    const upstreamImagePath = join(upstreamDir, "remote.png");
    await import("node:fs/promises").then(async (fs) => {
      await fs.writeFile(upstreamImagePath, "remote-image");
      await fs.writeFile(
        fakeServerPath,
        `import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const image = ${JSON.stringify(upstreamImagePath)};
const server = createServer((request, response) => {
  if (request.url === "/remote.png") {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(readFileSync(image));
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({
    data: [
      { url: "http://127.0.0.1:" + server.address().port + "/remote.png" },
      { b64_json: Buffer.from("base64-image").toString("base64"), mime_type: "image/png" }
    ]
  }));
});
server.listen(0, "127.0.0.1", () => {
  console.log(server.address().port);
});`,
      );
    });
    const server = execFile(process.execPath, [fakeServerPath]);
    const port = await new Promise<string>((resolve, reject) => {
      server.stdout?.once("data", (chunk: Buffer) =>
        resolve(chunk.toString("utf8").trim()),
      );
      server.once("error", reject);
    });

    try {
      const { stdout } = await execFileAsync(
        process.execPath,
        [
          "--import",
          "tsx",
          join(process.cwd(), "src/cli.ts"),
          "image",
          "--prompt",
          "artifact test",
          "--artifact-dir",
          artifactDir,
        ],
        {
          env: {
            ...process.env,
            XAI_BASE_URL: `http://127.0.0.1:${port}`,
          },
        },
      );
      const output = record(JSON.parse(stdout));
      const artifacts = output["artifacts"];
      if (!Array.isArray(artifacts)) {
        throw new Error("expected artifact array");
      }
      const first = record(artifacts[0]);
      const second = record(artifacts[1]);

      strictEqual(first["status"], "saved");
      strictEqual(second["status"], "saved");
      strictEqual(existsSync(String(first["path"])), true);
      strictEqual(existsSync(String(second["path"])), true);
      strictEqual(readFileSync(String(first["path"]), "utf8"), "remote-image");
      strictEqual(readFileSync(String(second["path"]), "utf8"), "base64-image");
      deepStrictEqual(
        artifacts.map((artifact) => record(artifact)["source"]),
        ["url", "base64"],
      );
    } finally {
      server.kill();
    }
  });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}
