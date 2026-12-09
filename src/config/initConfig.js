
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function initConfig(cwd = process.cwd()) {
  const configPath = join(cwd, "hookproof.config.json");

  const starterConfig = {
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
        observation: {
          windowMs: 500,
          intervalMs: 100,
        },
      },

      concurrentDuplicate: {
        enabled: true,
        deliveries: 10,
        repeats: 10,
        expectedCount: 1,
      },

      retryAfterFailure: {
        enabled: false,
        maxAttempts: 2,
        expectedCount: 1,
      },

      signatureValidation: {
        enabled: false,
        signingSecretEnv: "HOOKPROOF_SIGNING_SECRET",
        expectedValidStatus: 200,
        expectedInvalidStatus: 401,
        expectedUnsignedStatus: 401,
        verifyRejectedWrites: true,
      },
    },

    capture: {
      enabled: false,
      baseUrl: "http://127.0.0.1:4000",
      kind: "email",
      expectedCount: 1,
    },
  };

  try {
    await writeFile(
      configPath,
      JSON.stringify(starterConfig, null, 2) + "\n",
      {
        encoding: "utf8",
        flag: "wx",
      }
    );
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error(
        "hookproof.config.json already exists. Existing configuration was not changed."
      );
    }

    throw error;
  }

  return configPath;
}
