import { deepStrictEqual, equal, ok } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { PACKAGE_VERSION } from "../src/version.js";
import { record } from "./helpers.js";

describe("release metadata", () => {
  test("Given package metadata When release version is read Then npm and plugin versions are 0.2.0", () => {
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

    equal(packageJson["version"], "0.2.0");
    equal(lockRoot["version"], "0.2.0");
    equal(plugin["version"], "0.2.0");
    equal(PACKAGE_VERSION, "0.2.0");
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
});
