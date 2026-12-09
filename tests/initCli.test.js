
import test from "node:test";
import assert from "node:assert/strict";

import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  readFile,
  writeFile,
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

test("CLI validate checks configuration without running webhooks", async () => {
  const cwd = await mkdtemp(
    join(tmpdir(), "hookproof-cli-validate-")
  );

  try {
    // Generate a valid starter configuration
    const initResult = spawnSync(
      process.execPath,
      [cliPath, "init"],
      {
        cwd,
        encoding: "utf8",
      }
    );

    assert.equal(initResult.status, 0);

    // Validate the generated configuration
    const result = spawnSync(
      process.execPath,
      [cliPath, "validate"],
      {
        cwd,
        encoding: "utf8",
      }
    );

    // Validation should succeed
    assert.equal(result.status, 0);

    assert.match(
      result.stdout,
      /HookProof configuration is valid!/
    );

    assert.match(
      result.stdout,
      /Enabled scenarios: duplicateDelivery, concurrentDuplicate/
    );

    // Validation should not execute scenarios
    assert.doesNotMatch(
      result.stdout,
      /Running enabled scenarios/
    );

    // Validation should not generate a test report
    await assert.rejects(
      readFile(
        join(cwd, ".hookproof", "reports", "latest.json"),
        "utf8"
      ),
      { code: "ENOENT" }
    );
  } finally {
    await rm(cwd, {
      recursive: true,
      force: true,
    });
  }
});

test("CLI validate rejects invalid JSON configuration", async () => {
  const cwd = await mkdtemp(
    join(tmpdir(), "hookproof-invalid-config-")
  );

  try {
    // Create intentionally invalid JSON
    await writeFile(
      join(cwd, "hookproof.config.json"),
      "{ invalid json }",
      "utf8"
    );

    // Run the real CLI
    const result = spawnSync(
      process.execPath,
      [cliPath, "validate"],
      {
        cwd,
        encoding: "utf8",
      }
    );

    // Invalid configuration must return exit code 3
    assert.equal(result.status, 3);

    // Developer should see a configuration error
    assert.match(
      result.stderr,
      /Configuration error:/
    );

    // Validation must not run webhook scenarios
    assert.doesNotMatch(
      result.stdout,
      /Running enabled scenarios/
    );
  } finally {
    await rm(cwd, {
      recursive: true,
      force: true,
    });
  }
});

test("CLI validate rejects configuration with no enabled scenarios", async () => {
  const cwd = await mkdtemp(
    join(tmpdir(), "hookproof-no-scenarios-")
  );

  try {
    // Generate a valid starter configuration
    const initResult = spawnSync(
      process.execPath,
      [cliPath, "init"],
      { cwd, encoding: "utf8" }
    );

    assert.equal(initResult.status, 0);

    const configPath = join(cwd, "hookproof.config.json");

    const config = JSON.parse(
      await readFile(configPath, "utf8")
    );

    // Disable every scenario
    for (const scenario of Object.values(config.scenarios)) {
      scenario.enabled = false;
    }

    await writeFile(
      configPath,
      JSON.stringify(config, null, 2),
      "utf8"
    );

    // Validate the configuration
    const result = spawnSync(
      process.execPath,
      [cliPath, "validate"],
      { cwd, encoding: "utf8" }
    );

    assert.equal(result.status, 3);

    assert.match(
      result.stderr,
      /At least one scenario must be enabled/
    );

    assert.doesNotMatch(
      result.stdout,
      /HookProof configuration is valid!/
    );
  } finally {
    await rm(cwd, {
      recursive: true,
      force: true,
    });
  }
});

test("CLI version matches package.json version", async () => {
  // Read the actual package version
  const packageContent = await readFile(
    new URL("../package.json", import.meta.url),
    "utf8"
  );

  const packageJson = JSON.parse(packageContent);

  // Run the actual HookProof CLI
  const result = spawnSync(
    process.execPath,
    [cliPath, "--version"],
    {
      encoding: "utf8",
    }
  );

  // CLI must execute successfully
  assert.equal(result.status, 0);

  // Displayed version must match package.json
  assert.equal(
    result.stdout.trim(),
    packageJson.version
  );
});
