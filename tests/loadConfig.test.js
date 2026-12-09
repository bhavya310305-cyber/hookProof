
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfig } from "../src/config/loadConfig.js";

// Create a valid configuration for our tests
function createValidConfig() {
  return {
    targetUrl: "http://127.0.0.1:3000/webhook",

    mongo: {
      uri: "mongodb://127.0.0.1:27017",
      database: "hookproof_learning",
      collection: "payments",
    },

    scenarios: {
      duplicateDelivery: {
        enabled: true,
        deliveries: 3,
        expectedCount: 1,
      },

      concurrentDuplicate: {
        enabled: true,
        deliveries: 10,
        repeats: 10,
        expectedCount: 1,
      },
    },

    capture: {
      enabled: false,
      baseUrl: "http://127.0.0.1:4000",
      kind: "email",
      expectedCount: 1,
    },
  };
}

// Write a temporary config and clean it up afterward
async function withTempConfig(content, callback) {
  const folder = await mkdtemp(
    join(tmpdir(), "hookproof-config-")
  );

  const filePath = join(folder, "hookproof.config.json");

  try {
    const text =
      typeof content === "string"
        ? content
        : JSON.stringify(content);

    await writeFile(filePath, text, "utf8");

    return await callback(filePath);
  } finally {
    await rm(folder, {
      recursive: true,
      force: true,
    });
  }
}

test("config loader accepts valid configuration", async () => {
  await withTempConfig(createValidConfig(), async (path) => {
    const config = await loadConfig(path);

    assert.equal(
      config.targetUrl,
      "http://127.0.0.1:3000/webhook"
    );

    assert.equal(
      config.scenarios.duplicateDelivery.deliveries,
      3
    );
  });
});

test("config loader rejects invalid JSON", async () => {
  await withTempConfig("{ invalid json", async (path) => {
    await assert.rejects(
      loadConfig(path),
      /Invalid JSON/
    );
  });
});

test("config loader rejects non-local target URL", async () => {
  const config = createValidConfig();

  config.targetUrl = "https://example.com/webhook";

  await withTempConfig(config, async (path) => {
    await assert.rejects(
      loadConfig(path),
      /must point to a local receiver/
    );
  });
});

test("config loader rejects invalid delivery count", async () => {
  const config = createValidConfig();

  config.scenarios.duplicateDelivery.deliveries = 0;

  await withTempConfig(config, async (path) => {
    await assert.rejects(
      loadConfig(path),
      /must be an integer >= 1/
    );
  });
});

test("config loader reports a missing config file", async () => {
  await withTempConfig(createValidConfig(), async (path) => {
    const missingPath = join(
      path,
      "..",
      "missing-config.json"
    );

    await assert.rejects(
      loadConfig(missingPath),
      /configuration file not found/
    );
  });
});


test("config loader accepts valid observation settings", async () => {
  const config = createValidConfig();

  config.scenarios.duplicateDelivery.observation = {
    windowMs: 0,
    intervalMs: 10,
  };

  await withTempConfig(config, async (path) => {
    const loaded = await loadConfig(path);

    assert.deepEqual(
      loaded.scenarios.duplicateDelivery.observation,
      {
        windowMs: 0,
        intervalMs: 10,
      }
    );
  });
});

test("config loader rejects invalid observation objects", async () => {
  for (const observation of [null, "invalid", []]) {
    const config = createValidConfig();

    config.scenarios.duplicateDelivery.observation =
      observation;

    await withTempConfig(config, async (path) => {
      await assert.rejects(
        loadConfig(path),
        /observation must be an object/
      );
    });
  }
});

test("config loader rejects invalid observation windows", async () => {
  const invalidWindows = [-1, 1.5, 60001];

  for (const windowMs of invalidWindows) {
    const config = createValidConfig();

    config.scenarios.duplicateDelivery.observation = {
      windowMs,
      intervalMs: 100,
    };

    await withTempConfig(config, async (path) => {
      await assert.rejects(
        loadConfig(path),
        /observation\.windowMs/
      );
    });
  }
});

test("config loader rejects invalid observation intervals", async () => {
  const invalidIntervals = [0, -1, 1.5];

  for (const intervalMs of invalidIntervals) {
    const config = createValidConfig();

    config.scenarios.duplicateDelivery.observation = {
      windowMs: 500,
      intervalMs,
    };

    await withTempConfig(config, async (path) => {
      await assert.rejects(
        loadConfig(path),
        /observation\.intervalMs/
      );
    });
  }
});


test("config loader accepts signature database verification settings", async () => {
  for (const verifyRejectedWrites of [true, false]) {
    const config = createValidConfig();

    config.scenarios.signatureValidation = {
      enabled: true,
      signingSecretEnv: "HOOKPROOF_SIGNING_SECRET",
      expectedValidStatus: 200,
      expectedInvalidStatus: 401,
      expectedUnsignedStatus: 401,
      verifyRejectedWrites,
    };

    await withTempConfig(config, async (path) => {
      const loaded = await loadConfig(path);

      assert.equal(
        loaded.scenarios.signatureValidation.verifyRejectedWrites,
        verifyRejectedWrites
      );
    });
  }
});

test("config loader rejects invalid signature database verification settings", async () => {
  for (const verifyRejectedWrites of ["true", 1, null]) {
    const config = createValidConfig();

    config.scenarios.signatureValidation = {
      enabled: true,
      signingSecretEnv: "HOOKPROOF_SIGNING_SECRET",
      expectedValidStatus: 200,
      expectedInvalidStatus: 401,
      expectedUnsignedStatus: 401,
      verifyRejectedWrites,
    };

    await withTempConfig(config, async (path) => {
      await assert.rejects(
        loadConfig(path),
        /verifyRejectedWrites must be boolean/
      );
    });
  }
});
