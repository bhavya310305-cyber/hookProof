
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

// Check whether a value is a plain object
function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

// Validate required strings
function requireString(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${name} must be a non-empty string`);
  }
}

// Validate integer configuration values
function requireInteger(value, name, minimum = 1) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new Error(
      `${name} must be an integer >= ${minimum}`
    );
  }
}

// Validate local HTTP URLs
function validateLocalHttpUrl(value, name) {
  requireString(value, name);

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`${name} must use HTTP or HTTPS`);
  }

  const allowedHosts = [
    "127.0.0.1",
    "localhost",
    "[::1]",
  ];

  if (!allowedHosts.includes(url.hostname)) {
    throw new Error(
      `${name} must point to a local receiver`
    );
  }

  if (url.username || url.password) {
    throw new Error(
      `${name} must not contain credentials`
    );
  }
}

// Validate duplicate-delivery and concurrent scenarios
function validateScenario(
  scenario,
  name,
  concurrent = false
) {
  if (!isObject(scenario)) {
    throw new Error(`${name} must be an object`);
  }

  if (typeof scenario.enabled !== "boolean") {
    throw new Error(`${name}.enabled must be boolean`);
  }

  requireInteger(
    scenario.deliveries,
    `${name}.deliveries`
  );

  requireInteger(
    scenario.expectedCount,
    `${name}.expectedCount`,
    0
  );

  if (concurrent) {
    requireInteger(
      scenario.repeats,
      `${name}.repeats`
    );
  }

  // Optional database observation settings
  if (
    name === "scenarios.duplicateDelivery" &&
    scenario.observation !== undefined
  ) {
    const observation = scenario.observation;

    if (!isObject(observation)) {
      throw new Error(
        `${name}.observation must be an object`
      );
    }

    requireInteger(
      observation.windowMs,
      `${name}.observation.windowMs`,
      0
    );

    requireInteger(
      observation.intervalMs,
      `${name}.observation.intervalMs`,
      1
    );

    if (observation.windowMs > 60000) {
      throw new Error(
        `${name}.observation.windowMs must not exceed 60000`
      );
    }
  }
}

// Validate retry-after-failure scenario
function validateRetryScenario(scenario) {
  const name = "scenarios.retryAfterFailure";

  if (!isObject(scenario)) {
    throw new Error(`${name} must be an object`);
  }

  if (typeof scenario.enabled !== "boolean") {
    throw new Error(`${name}.enabled must be boolean`);
  }

  requireInteger(
    scenario.maxAttempts,
    `${name}.maxAttempts`,
    2
  );

  requireInteger(
    scenario.expectedCount,
    `${name}.expectedCount`,
    0
  );
}

// Validate signature-validation scenario
function validateSignatureScenario(scenario) {
  const name = "scenarios.signatureValidation";

  if (!isObject(scenario)) {
    throw new Error(`${name} must be an object`);
  }

  if (typeof scenario.enabled !== "boolean") {
    throw new Error(`${name}.enabled must be boolean`);
  }

  // Store the environment variable name, not the secret
  if (
    typeof scenario.signingSecretEnv !== "string" ||
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(
      scenario.signingSecretEnv
    )
  ) {
    throw new Error(
      `${name}.signingSecretEnv must be a valid environment variable name`
    );
  }

  // Validate expected HTTP response statuses
  const statusFields = [
    "expectedValidStatus",
    "expectedInvalidStatus",
    "expectedUnsignedStatus",
  ];

  for (const field of statusFields) {
    const value = scenario[field];

    if (
      !Number.isInteger(value) ||
      value < 100 ||
      value > 599
    ) {
      throw new Error(
        `${name}.${field} must be a valid HTTP status code`
      );
    }
  }

  // Optional database security verification
  if (
    scenario.verifyRejectedWrites !== undefined &&
    typeof scenario.verifyRejectedWrites !== "boolean"
  ) {
    throw new Error(
      `${name}.verifyRejectedWrites must be boolean`
    );
  }
}

// Main configuration loader
export async function loadConfig(
  configPath = "hookproof.config.json"
) {
  const fullPath = resolve(configPath);

  let content;

  // Read configuration file
  try {
    content = await readFile(fullPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(
        `HookProof configuration file not found: ${fullPath}`
      );
    }

    throw error;
  }

  let config;

  // Parse JSON configuration
  try {
    config = JSON.parse(content);
  } catch {
    throw new Error(
      "Invalid JSON in HookProof configuration"
    );
  }

  if (!isObject(config)) {
    throw new Error(
      "HookProof config must be an object"
    );
  }

  // 1. Validate webhook target
  validateLocalHttpUrl(
    config.targetUrl,
    "targetUrl"
  );

  // 2. Validate MongoDB configuration
  if (!isObject(config.mongo)) {
    throw new Error(
      "mongo configuration is required"
    );
  }

  requireString(config.mongo.uri, "mongo.uri");
  requireString(
    config.mongo.database,
    "mongo.database"
  );
  requireString(
    config.mongo.collection,
    "mongo.collection"
  );

  let mongoUrl;

  try {
    mongoUrl = new URL(config.mongo.uri);
  } catch {
    throw new Error(
      "mongo.uri must be a valid MongoDB URL"
    );
  }

  if (
    mongoUrl.protocol !== "mongodb:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(
      mongoUrl.hostname
    ) ||
    mongoUrl.username ||
    mongoUrl.password
  ) {
    throw new Error(
      "mongo.uri must be a local MongoDB URL without credentials"
    );
  }

  // 3. Validate scenarios configuration
  if (!isObject(config.scenarios)) {
    throw new Error(
      "scenarios configuration is required"
    );
  }

  // Duplicate Delivery
  validateScenario(
    config.scenarios.duplicateDelivery,
    "scenarios.duplicateDelivery"
  );

  // Concurrent Duplicate
  validateScenario(
    config.scenarios.concurrentDuplicate,
    "scenarios.concurrentDuplicate",
    true
  );

  // Retry After Failure (optional)
  if (
    config.scenarios.retryAfterFailure !== undefined
  ) {
    validateRetryScenario(
      config.scenarios.retryAfterFailure
    );
  }

  // Signature Validation (optional)
  if (
    config.scenarios.signatureValidation !== undefined
  ) {
    validateSignatureScenario(
      config.scenarios.signatureValidation
    );
  }

  // 4. Validate Capture Server configuration
  if (!isObject(config.capture)) {
    throw new Error(
      "capture configuration is required"
    );
  }

  if (typeof config.capture.enabled !== "boolean") {
    throw new Error(
      "capture.enabled must be boolean"
    );
  }

  if (config.capture.enabled) {
    validateLocalHttpUrl(
      config.capture.baseUrl,
      "capture.baseUrl"
    );

    if (
      !["email", "api"].includes(config.capture.kind)
    ) {
      throw new Error(
        "capture.kind must be email or api"
      );
    }

    requireInteger(
      config.capture.expectedCount,
      "capture.expectedCount",
      0
    );
  }

  // Return validated configuration
  return config;
}
