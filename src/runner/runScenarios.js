
import { runDuplicateDelivery } from "../scenarios/duplicateDelivery.js";
import { runConcurrentDuplicate } from "../scenarios/concurrentDuplicate.js";

import { runRetryAfterFailure } from "../scenarios/retryAfterFailure.js";
import { sendWebhook } from "../executor/sendWebhook.js";
import { runSignatureValidation } from "../scenarios/signatureValidation.js";

// Run one scenario without crashing the entire runner
async function executeSafely(scenarioName, execute) {
  try {
    const result = await execute();

    return {
      ...result,
      status: result.passed ? "passed" : "failed",
    };
  } catch (error) {
    return {
      scenario: scenarioName,
      status: "error",
      passed: false,

        error: {
        message:
            error instanceof Error
            ? error.message
            : String(error),

        ...(error?.code === "UNSAFE_WEBHOOK_URL"
            ? { code: "UNSAFE_WEBHOOK_URL" }
            : {}),
        }
    };
  }
}

export async function runScenarios(config) {
  const duplicate = config.scenarios.duplicateDelivery;
  const concurrent = config.scenarios.concurrentDuplicate;

  // Prevent misleading PASS when nothing is enabled


if (
  !duplicate.enabled &&
  !concurrent.enabled &&
  !config.scenarios.retryAfterFailure?.enabled &&
  !config.scenarios.signatureValidation?.enabled
) {


    throw new Error(
      "No scenarios are enabled in HookProof configuration"
    );
  }

  const results = [];

  // Scenario 1: Sequential duplicate delivery
  if (duplicate.enabled) {
    const result = await executeSafely(
      "duplicate-delivery",
      () =>
        runDuplicateDelivery({
          targetUrl: config.targetUrl,
          mongo: config.mongo,
          deliveries: duplicate.deliveries,
          expectedCount: duplicate.expectedCount,
          observation: duplicate.observation,


          capture: config.capture.enabled
            ? {
                baseUrl: config.capture.baseUrl,
                kind: config.capture.kind,
                expectedCount: config.capture.expectedCount,
              }
            : null,
        })
    );

    results.push(result);
  }

  // Scenario 2: Concurrent duplicate delivery
  if (concurrent.enabled) {
    const result = await executeSafely(
      "concurrent-duplicate",
      () =>
        runConcurrentDuplicate({
          targetUrl: config.targetUrl,
          mongo: config.mongo,
          deliveries: concurrent.deliveries,
          repeats: concurrent.repeats,
          expectedCount: concurrent.expectedCount,
        })
    );

    results.push(result);
  }


// Scenario 3: Retry after temporary failure
const retry = config.scenarios.retryAfterFailure;

if (retry?.enabled) {
  const result = await executeSafely(
    "retry-after-failure",
    () =>
      runRetryAfterFailure({
        targetUrl: config.targetUrl,
        mongo: config.mongo,
        maxAttempts: retry.maxAttempts,
        expectedCount: retry.expectedCount,

        // HTTP delivery adapter

        deliver: (event, url) => sendWebhook(url, event),
      })
  );

  results.push(result);
}


// Scenario 4: Webhook signature validation
const signature = config.scenarios.signatureValidation;

if (signature?.enabled) {
  const result = await executeSafely(
    "signature-validation",
    () => {
      // Read signing secret from environment variable
      const signingSecret =
        process.env[signature.signingSecretEnv];

      // Never silently use an empty secret
      if (
        typeof signingSecret !== "string" ||
        !signingSecret.trim()
      ) {
        throw new Error(
          `Missing signing secret in environment variable: ${signature.signingSecretEnv}`
        );
      }


    return runSignatureValidation({
    targetUrl: config.targetUrl,
    signingSecret,

    expectedValidStatus:
        signature.expectedValidStatus,

    expectedInvalidStatus:
        signature.expectedInvalidStatus,

    expectedUnsignedStatus:
        signature.expectedUnsignedStatus,

    // Enable DB checks only when explicitly configured
    mongo: signature.verifyRejectedWrites === true
        ? config.mongo
        : null,
    });

    }
  );

  results.push(result);
}


  // Calculate the combined result
  const hasError = results.some(
    (result) => result.status === "error"
  );

  const passed = results.every(
    (result) => result.passed
  );

  const status = hasError
    ? "error"
    : passed
      ? "passed"
      : "failed";

  return {
    status,
    passed,
    totalScenarios: results.length,
    results,
    finishedAt: new Date().toISOString(),
  };
}
