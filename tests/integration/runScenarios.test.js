
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runScenarios } from "../../src/runner/runScenarios.js";

test("runner executes only enabled scenarios", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_runner_test_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;

  // Temporary duplicate-safe webhook receiver
  const server = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;

    const config = {
      targetUrl: `http://127.0.0.1:${port}/webhook`,

      mongo: {
        uri,
        database,
        collection: "payments",
      },

      scenarios: {
        duplicateDelivery: {
          enabled: true,
          deliveries: 3,
          expectedCount: 1,
        },

        concurrentDuplicate: {
          enabled: false,
          deliveries: 3,
          repeats: 2,
          expectedCount: 1,
        },
      },

      capture: {
        enabled: false,
      },
    };

    // Execute the central Scenario Runner
    const result = await runScenarios(config);

    // Exactly one scenario should execute
    assert.equal(result.totalScenarios, 1);

    // That scenario should be duplicate-delivery
    assert.equal(
      result.results[0].scenario,
      "duplicate-delivery"
    );

    // Correct receiver should pass
    assert.equal(result.results[0].passed, true);
    assert.equal(result.passed, true);

    // Database assertion should report one payment
    const paymentAssertion = result.results[0].assertions.find(
      (item) => item.name === "paymentCount"
    );

    assert.equal(paymentAssertion.actual, 1);
  } finally {
    try {
      if (listening) {
        await new Promise((resolve) => {
          server.close(resolve);
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        await client.close();
      }
    }
  }
});



test("runner executes both enabled scenarios", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_runner_both_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;

  // Temporary receiver with database-level duplicate protection
  const server = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;

    const config = {
      targetUrl: `http://127.0.0.1:${port}/webhook`,

      mongo: {
        uri,
        database,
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
          deliveries: 3,
          repeats: 2,
          expectedCount: 1,
        },
      },

      capture: {
        enabled: false,
      },
    };

    // Execute both scenarios
    const result = await runScenarios(config);

    assert.equal(result.totalScenarios, 2);
    assert.equal(result.passed, true);

    assert.equal(
      result.results[0].scenario,
      "duplicate-delivery"
    );

    assert.equal(
      result.results[1].scenario,
      "concurrent-duplicate"
    );

    assert.ok(
      result.results.every((scenario) => scenario.passed)
    );

    assert.equal(
      result.results[1].summary.totalRuns,
      2
    );

    assert.equal(
      result.results[1].summary.failedRuns,
      0
    );
  } finally {
    try {
      if (listening) {
        await new Promise((resolve, reject) => {
          server.close((error) =>
            error ? reject(error) : resolve()
          );
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        await client.close();
      }
    }
  }
});


test("runner reports overall failure when one scenario fails", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_runner_fail_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;

  // Temporary duplicate-safe webhook receiver
  const server = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;

    const config = {
      targetUrl: `http://127.0.0.1:${port}/webhook`,

      mongo: {
        uri,
        database,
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
          deliveries: 3,
          repeats: 2,

          // Deliberately incorrect expectation
          // to force this scenario to FAIL
          expectedCount: 2,
        },
      },

      capture: {
        enabled: false,
      },
    };

    const result = await runScenarios(config);

    // Both scenarios must execute
    assert.equal(result.totalScenarios, 2);

    // First scenario should PASS
    assert.equal(result.results[0].passed, true);

    // Second scenario should FAIL
    assert.equal(result.results[1].passed, false);

    // Overall result must FAIL
    assert.equal(result.passed, false);

    // Both concurrent runs should fail their assertion
    assert.equal(result.results[1].summary.failedRuns, 2);

    // No duplicate inserts actually occurred
    assert.equal(result.results[1].summary.duplicateRuns, 0);

    const paymentAssertion =
      result.results[1].runs[0].assertions.find(
        (assertion) => assertion.name === "paymentCount"
      );

    assert.equal(paymentAssertion.expected, 2);
    assert.equal(paymentAssertion.actual, 1);

  } finally {
    try {
      if (listening) {
        await new Promise((resolve) => {
          server.close(resolve);
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        await client.close();
      }
    }
  }
});


test("runner rejects configuration with no enabled scenarios", async () => {
  const config = {
    scenarios: {
      duplicateDelivery: {
        enabled: false,
      },
      concurrentDuplicate: {
        enabled: false,
      },
    },
  };

  await assert.rejects(
    runScenarios(config),
    /No scenarios are enabled/
  );
});



test("runner continues after one scenario encounters an error", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_runner_recovery_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;

  // Temporary receiver with duplicate protection
  const server = createServer(async (req, res) => {
    // Simulate an unavailable Capture Observer service
    if (req.method === "GET" && req.url.startsWith("/captures")) {
      res.writeHead(503);
      res.end("Capture service unavailable");
      return;
    }

    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      res.writeHead(200);
      res.end("OK");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const config = {
      targetUrl: `${baseUrl}/webhook`,

      mongo: {
        uri,
        database,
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
          deliveries: 3,
          repeats: 2,
          expectedCount: 1,
        },
      },

      capture: {
        enabled: true,
        baseUrl,
        kind: "email",
        expectedCount: 1,
      },
    };

    const result = await runScenarios(config);

    // Both enabled scenarios must produce results
    assert.equal(result.totalScenarios, 2);
    assert.equal(result.results.length, 2);

    // First scenario encounters a capture observer error
    assert.equal(
      result.results[0].scenario,
      "duplicate-delivery"
    );

    assert.equal(result.results[0].status, "error");
    assert.equal(result.results[0].passed, false);

    assert.ok(
      typeof result.results[0].error.message === "string"
    );

    // Second scenario must still execute successfully
    assert.equal(
      result.results[1].scenario,
      "concurrent-duplicate"
    );

    assert.equal(result.results[1].status, "passed");
    assert.equal(result.results[1].passed, true);

    assert.equal(
      result.results[1].summary.totalRuns,
      2
    );

    assert.equal(
      result.results[1].summary.failedRuns,
      0
    );

    // Overall status must reflect the execution error
    assert.equal(result.status, "error");
    assert.equal(result.passed, false);

  } finally {
    try {
      if (listening) {
        await new Promise((resolve, reject) => {
          server.close((error) =>
            error ? reject(error) : resolve()
          );
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        await client.close();
      }
    }
  }
});


test("runner applies configured MongoDB observation timing", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_observation_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      // Save the event exactly once before responding
      await collection.updateOne(
        { eventId: event.eventId },
        { $setOnInsert: { eventId: event.eventId } },
        { upsert: true }
      );

      res.writeHead(200);
      res.end("OK");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  let connected = false;

  try {
    await client.connect();
    connected = true;

    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const port = server.address().port;

    const config = {
      targetUrl: `http://127.0.0.1:${port}/webhook`,

      mongo: {
        uri,
        database,
        collection: "payments",
      },

      scenarios: {
        duplicateDelivery: {
          enabled: true,
          deliveries: 3,
          expectedCount: 1,

          // Custom timing: observe exactly once
          observation: {
            windowMs: 0,
            intervalMs: 10,
          },
        },

        concurrentDuplicate: {
          enabled: false,
        },

        retryAfterFailure: {
          enabled: false,
        },
      },

      capture: {
        enabled: false,
      },
    };

    const result = await runScenarios(config);

    assert.equal(result.totalScenarios, 1);
    assert.equal(result.status, "passed");

    const duplicate = result.results[0];

    assert.equal(duplicate.scenario, "duplicate-delivery");
    assert.equal(duplicate.passed, true);

    const observation = duplicate.evidence.paymentObservation;

    // windowMs = 0 must produce exactly one sample
    assert.deepEqual(observation.samples, [1]);

    assert.equal(observation.finalCount, 1);
    assert.equal(observation.maxCount, 1);

  } finally {
    try {
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) =>
            error ? reject(error) : resolve()
          );
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        await client.close();
      }
    }
  }
});
