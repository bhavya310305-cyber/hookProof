
import test from "node:test";
import assert from "node:assert/strict";

import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";

import { tmpdir } from "node:os";
import { join } from "node:path";

import { initConfig } from "../src/config/initConfig.js";

// Create an isolated temporary folder for each test
async function withTempDir(callback) {
  const cwd = await mkdtemp(
    join(tmpdir(), "hookproof-init-")
  );

  try {
    await callback(cwd);
  } finally {
    await rm(cwd, {
      recursive: true,
      force: true,
    });
  }
}

// Test 1: Creates a valid starter configuration
test("initConfig creates a starter configuration", async () => {
  await withTempDir(async (cwd) => {
    const configPath = await initConfig(cwd);

    assert.equal(
      configPath,
      join(cwd, "hookproof.config.json")
    );

    const content = await readFile(
      configPath,
      "utf8"
    );

    const config = JSON.parse(content);

    assert.equal(
      config.targetUrl,
      "http://127.0.0.1:3000/webhook"
    );

    assert.equal(
      config.mongo.database,
      "hookproof_learning"
    );

    assert.equal(
      config.scenarios.duplicateDelivery.enabled,
      true
    );

    assert.equal(
      config.scenarios.concurrentDuplicate.enabled,
      true
    );

    assert.equal(
      config.scenarios.retryAfterFailure.enabled,
      false
    );

    assert.equal(
      config.scenarios.signatureValidation.enabled,
      false
    );

    assert.equal(config.capture.enabled, false);
  });
});

// Test 2: Never overwrites existing configuration
test("initConfig preserves an existing config file", async () => {
  await withTempDir(async (cwd) => {
    const configPath = join(
      cwd,
      "hookproof.config.json"
    );

    const originalContent =
      '{"customSetting":"keep-this-value"}\n';

    await writeFile(
      configPath,
      originalContent,
      "utf8"
    );

    await assert.rejects(
      initConfig(cwd),
      /already exists/
    );

    const savedContent = await readFile(
      configPath,
      "utf8"
    );

    assert.equal(savedContent, originalContent);
  });
});

// Test 3: Reports filesystem errors
test("initConfig propagates filesystem errors", async () => {
  await withTempDir(async (cwd) => {
    const missingDirectory = join(
      cwd,
      "nonexistent-folder"
    );

    await assert.rejects(
      initConfig(missingDirectory),
      { code: "ENOENT" }
    );
  });
});
