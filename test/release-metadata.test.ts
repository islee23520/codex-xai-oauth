import { deepStrictEqual, equal, ok } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { PACKAGE_VERSION } from "../src/version.js";
import { record } from "./helpers.js";

describe("release metadata", () => {
  test("Given package metadata When release version is read Then npm and plugin versions are 0.2.2", () => {
    const packageJson = record(
      JSON.parse(readFileSync("package.json", "utf8")),
    );
    const packageLock = record(
      JSON.parse(readFileSync("package-lock.json", "utf8")),
    );
    const lockPackages = record(packageLock["packages"]);
    const lockRoot = record(lockPackages[""]);
    const plugin = record(
      JSON.parse(readFileSync(".codex-plugin/plugin.json", "utf8")),
    );

    equal(packageJson["version"], "0.2.2");
    equal(packageLock["version"], "0.2.2");
    equal(lockRoot["version"], "0.2.2");
    equal(plugin["version"], "0.2.2");
    equal(PACKAGE_VERSION, "0.2.2");
  });

  test("Given plugin metadata When read Then image guidance mentions artifacts and proxy options", () => {
    const plugin = record(
      JSON.parse(readFileSync(".codex-plugin/plugin.json", "utf8")),
    );
    const pluginInterface = record(plugin["interface"]);
    const prompts = pluginInterface["defaultPrompt"];
    if (!Array.isArray(prompts)) {
      throw new Error("expected default prompts");
    }
    const skill = readFileSync("skills/xai-grok/SKILL.md", "utf8");
    const readme = readFileSync("README.md", "utf8");

    ok(
      prompts.some(
        (prompt) =>
          typeof prompt === "string" &&
          prompt.includes("xai_image_generate") &&
          prompt.includes("artifact_dir"),
      ),
    );
    deepStrictEqual(
      ["artifact_dir", "response_format", "b64_json"].map((text) =>
        skill.includes(text),
      ),
      [true, true, true],
    );
    deepStrictEqual(
      ["--artifact-dir", "response_format", "n", "resolution"].map((text) =>
        readme.includes(text),
      ),
      [true, true, true, true],
    );
  });

  test("Given README tool claims When skills are bundled Then every xai tool has a dedicated skill", () => {
    const readme = readFileSync("README.md", "utf8");
    const toolNames = readme
      .split("\n")
      .filter((line) => line.startsWith("- `xai_"))
      .map((line) => line.slice(3, line.indexOf("`", 3)));
    const skillNames = new Set(
      [
        "skills/xai-status/SKILL.md",
        "skills/xai-login-instructions/SKILL.md",
        "skills/xai-generate-text/SKILL.md",
        "skills/xai-web-search/SKILL.md",
        "skills/xai-x-search/SKILL.md",
        "skills/xai-image-generate/SKILL.md",
        "skills/xai-tts/SKILL.md",
        "skills/xai-video-generate/SKILL.md",
      ].map((path) => {
        const skill = readFileSync(path, "utf8");
        const match = /^name: (.+)$/m.exec(skill);
        if (!match) {
          throw new Error(`missing skill name in ${path}`);
        }
        return match[1];
      }),
    );

    deepStrictEqual(
      toolNames.map((toolName) => skillNames.has(toolName)),
      toolNames.map(() => true),
    );
  });

  test("Given release notes When next release is prepared Then skill registration changes are documented", () => {
    const releaseNotes = readFileSync("RELEASE_NOTES.md", "utf8");
    const npmIgnore = readFileSync(".npmignore", "utf8");

    deepStrictEqual(
      [
        "## 0.2.2",
        "~/.grok/auth.json",
        "shared xAI OIDC",
        "legacy fallback",
      ].map((text) => releaseNotes.includes(text)),
      [true, true, true, true],
    );
    ok(npmIgnore.includes("!RELEASE_NOTES.md"));
  });
});
