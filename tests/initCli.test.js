
import test from "node:test";
import assert from "node:assert/strict";

import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cliPath = fileURLToPath(
  new URL("../src/cli/index.js", import.meta.url)
);

test("CLI init creates config and prevents overwriting", async () => {
  const cwd = await mkdtemp(
    join(tmpdir(), "hookproof-cli-init-")
  );

  try {
    // First execution: create configuration
    const firstRun = spawnSync(
      process.execPath,
      [cliPath, "init"],
      {
        cwd,
        encoding: "utf8",
      }
    );

    assert.equal(firstRun.status, 0);

    assert.match(
      firstRun.stdout,
      /HookProof configuration created!/
    );

    const configPath = join(
      cwd,
      "hookproof.config.json"
    );

    const originalContent = await readFile(
      configPath,
      "utf8"
    );

    const config = JSON.parse(originalContent);

    assert.equal(
      config.targetUrl,
      "http://127.0.0.1:3000/webhook"
    );

    assert.equal(
      config.scenarios.duplicateDelivery.enabled,
      true
    );

    // Second execution: existing file must be protected
    const secondRun = spawnSync(
      process.execPath,
      [cliPath, "init"],
      {
        cwd,
        encoding: "utf8",
      }
    );

    assert.equal(secondRun.status, 3);

    assert.match(
      secondRun.stderr,
      /already exists/
    );

    // Verify the original file was not modified
    const finalContent = await readFile(
      configPath,
      "utf8"
    );

    assert.equal(finalContent, originalContent);
  } finally {
    await rm(cwd, {
      recursive: true,
      force: true,
    });
  }
});


test("CLI suggests init when configuration is missing", async () => {
  const cwd = await mkdtemp(
    join(tmpdir(), "hookproof-missing-config-")
  );

  try {
    const result = spawnSync(
      process.execPath,
      [cliPath, "test"],
      {
        cwd,
        encoding: "utf8",
      }
    );

    // Missing configuration is an execution error
    assert.equal(result.status, 3);

    // Error should explain what is missing
    assert.match(
      result.stderr,
      /HookProof configuration file not found:/
    );

    // Error should suggest the solution
    assert.match(
      result.stderr,
      /Tip: Run `hookproof init` to create a starter configuration\./
    );
  } finally {
    await rm(cwd, {
      recursive: true,
      force: true,
    });
  }
});
