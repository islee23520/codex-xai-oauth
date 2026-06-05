import { deepStrictEqual, strictEqual } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, test } from "node:test";
import type {
  ImageArtifact,
  SavedImageArtifact,
} from "../src/xai/image-artifacts.js";
import { artifactImageGenerationResult } from "../src/xai/image-artifacts.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { force: true, recursive: true });
    }
  }
});

describe("xAI image artifacts", () => {
  test("Given URL image data When image artifacts are requested Then every image is saved locally", async () => {
    const artifactDir = tempArtifactDir();
    const pngBytes = Buffer.from("png-image");
    const jpgBytes = Buffer.from("jpg-image");
    const downloads = new Map<string, Response>([
      [
        "https://example.test/first.png",
        new Response(pngBytes, { headers: { "content-type": "image/png" } }),
      ],
      [
        "https://example.test/second",
        new Response(jpgBytes, { headers: { "content-type": "image/jpeg" } }),
      ],
    ]);
    const fetchImage = async (url: string): Promise<Response> => {
      const response = downloads.get(url);
      if (!response) {
        throw new Error(`unexpected URL ${url}`);
      }
      return response;
    };

    const result = await artifactImageGenerationResult(
      {
        data: [
          { url: "https://example.test/first.png" },
          { url: "https://example.test/second", mime_type: "image/jpeg" },
        ],
      },
      { artifactDir, fetchImage },
    );

    deepStrictEqual(
      result.artifacts.map((artifact) => artifact.status),
      ["saved", "saved"],
    );
    strictEqual(
      readFileSync(savedArtifact(result.artifacts, 0).path, "utf8"),
      "png-image",
    );
    strictEqual(
      readFileSync(savedArtifact(result.artifacts, 1).path, "utf8"),
      "jpg-image",
    );
    deepStrictEqual(savedArtifactBasenames(result.artifacts), [
      "image-1.png",
      "image-2.jpg",
    ]);
  });

  test("Given base64 image data When multiple images are returned Then each image is decoded to an artifact", async () => {
    const artifactDir = tempArtifactDir();

    const result = await artifactImageGenerationResult(
      {
        data: [
          {
            b64_json: Buffer.from("first-image").toString("base64"),
            mime_type: "image/png",
          },
          {
            b64_json: Buffer.from("second-image").toString("base64"),
            mime_type: "image/jpeg",
          },
        ],
      },
      { artifactDir },
    );

    deepStrictEqual(
      result.artifacts.map((artifact) => artifact.status),
      ["saved", "saved"],
    );
    strictEqual(
      readFileSync(savedArtifact(result.artifacts, 0).path, "utf8"),
      "first-image",
    );
    strictEqual(
      readFileSync(savedArtifact(result.artifacts, 1).path, "utf8"),
      "second-image",
    );
    deepStrictEqual(savedArtifactBasenames(result.artifacts), [
      "image-1.png",
      "image-2.jpg",
    ]);
  });

  test("Given URL download fails When image artifacting runs Then fallback URL metadata is preserved", async () => {
    const artifactDir = tempArtifactDir();
    const fetchImage = async (): Promise<Response> => {
      throw new Error("download failed");
    };

    const result = await artifactImageGenerationResult(
      { data: [{ url: "https://example.test/missing.png" }] },
      { artifactDir, fetchImage },
    );

    deepStrictEqual(result.artifacts, [
      {
        index: 0,
        source: "url",
        status: "remote",
        url: "https://example.test/missing.png",
        error: "download failed",
      },
    ]);
  });
});

function tempArtifactDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "codex-xai-artifacts-"));
  tempDirs.push(dir);
  return dir;
}

function savedArtifact(
  artifacts: readonly ImageArtifact[],
  index: number,
): SavedImageArtifact {
  const artifact = artifacts[index];
  if (artifact?.status !== "saved") {
    throw new Error(`expected saved artifact at index ${index}`);
  }
  return artifact;
}

function savedArtifactBasenames(
  artifacts: readonly ImageArtifact[],
): readonly string[] {
  return artifacts.map((_, index) =>
    basename(savedArtifact(artifacts, index).path),
  );
}
