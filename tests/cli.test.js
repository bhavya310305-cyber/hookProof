
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

const uri = "mongodb://127.0.0.1:27017";

const cliPath = fileURLToPath(
  new URL("../src/cli/index.js", import.meta.url)
);

// Run the actual CLI in a separate Node.js process
function runCli(cwd, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [cliPath, "test", ...args],
      {
        cwd,
        windowsHide: true,
      }
    );

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);

    child.on("close", (exitCode) => {
      resolve({ exitCode, stdout, stderr });
    });
  });
}

// Use a temporary configuration file
async function withTempConfig(config, callback) {
  const folder = await mkdtemp(
    join(tmpdir(), "hookproof-cli-test-")
  );

  try {
    await writeFile(
      join(folder, "hookproof.config.json"),
      typeof config === "string"
        ? config
        : JSON.stringify(config),
      "utf8"
    );

    return await callback(folder);
  } finally {
    await rm(folder, {
      recursive: true,
      force: true,
    });
  }
}

// Build configuration with only Duplicate Delivery enabled
function createConfig(targetUrl, database) {
  return {
    targetUrl,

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
        observation: {
          windowMs: 0,
          intervalMs: 10,
        },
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
}

// Create a temporary local receiver and MongoDB database
async function withReceiver(savePayment, callback) {
  const database =
    `hookproof_cli_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const payments = client
    .db(database)
    .collection("payments");

  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      if (savePayment) {
        // Correct receiver: save event exactly once
        await payments.updateOne(
          { eventId: event.eventId },
          { $setOnInsert: { eventId: event.eventId } },
          { upsert: true }
        );
      }

      // Return HTTP 200 in both test cases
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

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    return await callback({ targetUrl, database });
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
}

// TEST 1 — Correct receiver should PASS
test("CLI returns exit code 0 for passing scenarios", async () => {
  await withReceiver(true, async ({ targetUrl, database }) => {
    await withTempConfig(
      createConfig(targetUrl, database),
      async (cwd) => {
        const result = await runCli(cwd);

        assert.equal(result.exitCode, 0);
        assert.match(
          result.stdout,
          /Overall Status: PASSED/
        );
      }
    );
  });
});

// TEST 2 — Receiver acknowledges but does not save payment
test("CLI returns exit code 1 for failed assertions", async () => {
  await withReceiver(false, async ({ targetUrl, database }) => {
    await withTempConfig(
      createConfig(targetUrl, database),
      async (cwd) => {
        const result = await runCli(cwd);

        assert.equal(result.exitCode, 1);
        assert.match(
          result.stdout,
          /Overall Status: FAILED/
        );

        assert.match(
          result.stdout,
          /paymentCount/
        );
      }
    );
  });
});

// TEST 3 — Invalid configuration should produce ERROR
test("CLI returns exit code 3 for invalid configuration", async () => {
  await withTempConfig(
    "{ invalid json",
    async (cwd) => {
      const result = await runCli(cwd);

      assert.equal(result.exitCode, 3);

      assert.match(
        result.stderr,
        /Invalid JSON in HookProof configuration/
      );
    }
  );
});


test("CLI generates a JSON report with actual scenario results", async () => {
  await withReceiver(true, async ({ targetUrl, database }) => {
    await withTempConfig(
      createConfig(targetUrl, database),
      async (cwd) => {
        // Run the real HookProof CLI
        const result = await runCli(cwd);

        // CLI should complete successfully
        assert.equal(result.exitCode, 0);

        assert.match(
          result.stdout,
          /Overall Status: PASSED/
        );

        // Report must be saved inside the test folder
        const reportPath = join(
          cwd,
          ".hookproof",
          "reports",
          "latest.json"
        );

        // Read the actual report written by the CLI
        const content = await readFile(
          reportPath,
          "utf8"
        );

        const report = JSON.parse(content);

        // Verify report metadata
        assert.equal(report.schemaVersion, 1);
        assert.equal(report.status, "passed");
        assert.equal(report.passed, true);
        assert.equal(report.totalScenarios, 1);

        assert.ok(
          !Number.isNaN(Date.parse(report.generatedAt))
        );

        // Verify actual scenario results
        assert.equal(report.results.length, 1);

        const scenario = report.results[0];

        assert.equal(
          scenario.scenario,
          "duplicate-delivery"
        );

        assert.equal(scenario.status, "passed");
        assert.equal(scenario.passed, true);

        // Verify database observations
        const paymentAssertion = scenario.assertions.find(
          (item) => item.name === "paymentCount"
        );

        assert.ok(paymentAssertion);
        assert.equal(paymentAssertion.expected, 1);
        assert.equal(paymentAssertion.actual, 1);
        assert.equal(paymentAssertion.passed, true);

        // Verify HTTP delivery evidence
        assert.deepEqual(
          scenario.evidence.httpStatuses,
          [200, 200, 200]
        );

        // Verify report location is printed in CLI output
        assert.match(
          result.stdout,
          /JSON Report:/
        );
      }
    );
  });
});


test("CLI saves failed scenario evidence in JSON report", async () => {
  // Receiver returns HTTP 200 but saves no payment
  await withReceiver(false, async ({ targetUrl, database }) => {
    await withTempConfig(
      createConfig(targetUrl, database),
      async (cwd) => {
        // Execute the actual HookProof CLI
        const result = await runCli(cwd);

        // Failed assertions must produce exit code 1
        assert.equal(result.exitCode, 1);

        assert.match(
          result.stdout,
          /Overall Status: FAILED/
        );

        // Read report saved by the CLI
        const reportPath = join(
          cwd,
          ".hookproof",
          "reports",
          "latest.json"
        );

        const report = JSON.parse(
          await readFile(reportPath, "utf8")
        );

        // Overall report must indicate failure
        assert.equal(report.schemaVersion, 1);
        assert.equal(report.status, "failed");
        assert.equal(report.passed, false);
        assert.equal(report.totalScenarios, 1);

        // Verify failed scenario details
        const scenario = report.results[0];

        assert.equal(
          scenario.scenario,
          "duplicate-delivery"
        );

        assert.equal(scenario.status, "failed");
        assert.equal(scenario.passed, false);

        // Find database assertion
        const paymentAssertion = scenario.assertions.find(
          (item) => item.name === "paymentCount"
        );

        assert.ok(paymentAssertion);

        assert.equal(paymentAssertion.expected, 1);
        assert.equal(paymentAssertion.actual, 0);
        assert.equal(paymentAssertion.passed, false);

        // HTTP responses should still be successful
        const responseAssertion = scenario.assertions.find(
          (item) => item.name === "successfulResponses"
        );

        assert.ok(responseAssertion);
        assert.equal(responseAssertion.expected, 3);
        assert.equal(responseAssertion.actual, 3);
        assert.equal(responseAssertion.passed, true);

        // Verify HTTP evidence
        assert.deepEqual(
          scenario.evidence.httpStatuses,
          [200, 200, 200]
        );

        // Verify observation evidence
        assert.equal(
          scenario.evidence.paymentObservation.finalCount,
          0
        );

        // CLI should print the report location
        assert.match(result.stdout, /JSON Report:/);
      }
    );
  });
});


test("CLI saves execution errors in JSON report", async () => {
  await withReceiver(
    true,
    async ({ targetUrl, database }) => {
      const config = createConfig(targetUrl, database);

      // Enable Capture Observer
      config.capture = {
        enabled: true,

        // Use our temporary receiver as the capture URL.
        // It returns HTTP 404 for GET /captures.
        baseUrl: new URL(targetUrl).origin,

        kind: "email",
        expectedCount: 1,
      };

      await withTempConfig(config, async (cwd) => {
        // Run the real HookProof CLI
        const result = await runCli(cwd);

        // Execution error must return exit code 3
        assert.equal(result.exitCode, 3);

        assert.match(
          result.stdout,
          /Overall Status: ERROR/
        );

        // CLI must still save a JSON report
        assert.match(
          result.stdout,
          /JSON Report:/
        );

        const reportPath = join(
          cwd,
          ".hookproof",
          "reports",
          "latest.json"
        );

        const report = JSON.parse(
          await readFile(reportPath, "utf8")
        );

        // Verify overall report
        assert.equal(report.schemaVersion, 1);
        assert.equal(report.status, "error");
        assert.equal(report.passed, false);
        assert.equal(report.totalScenarios, 1);

        // Verify scenario error
        const scenario = report.results[0];

        assert.equal(
          scenario.scenario,
          "duplicate-delivery"
        );

        assert.equal(scenario.status, "error");
        assert.equal(scenario.passed, false);

        assert.ok(scenario.error);

        assert.match(
          scenario.error.message,
          /Capture Server returned HTTP 404/
        );
      });
    }
  );
});


test("CLI saves JSON report to a custom path", async () => {
  await withReceiver(true, async ({ targetUrl, database }) => {
    await withTempConfig(
      createConfig(targetUrl, database),
      async (cwd) => {
        const customPath = ".hookproof/reports/ci.json";

        // Run real CLI with custom report option
        const result = await runCli(cwd, [
          "--report",
          customPath,
        ]);

        // CLI should pass
        assert.equal(result.exitCode, 0);

        assert.match(
          result.stdout,
          /Overall Status: PASSED/
        );

        // Verify custom report file was created
        const reportPath = join(
          cwd,
          ".hookproof",
          "reports",
          "ci.json"
        );

        const content = await readFile(
          reportPath,
          "utf8"
        );

        const report = JSON.parse(content);

        // Verify actual report data
        assert.equal(report.schemaVersion, 1);
        assert.equal(report.status, "passed");
        assert.equal(report.passed, true);
        assert.equal(report.totalScenarios, 1);

        assert.equal(
          report.results[0].scenario,
          "duplicate-delivery"
        );

        // CLI should display the selected report path
        assert.match(
          result.stdout,
          /ci\.json/
        );

        // Default report must not be created
        await assert.rejects(
          readFile(
            join(
              cwd,
              ".hookproof",
              "reports",
              "latest.json"
            ),
            "utf8"
          ),
          { code: "ENOENT" }
        );
      }
    );
  });
});


test("CLI saves failed results to a custom CI report path", async () => {
  // Receiver returns HTTP 200 but does not save payment
  await withReceiver(false, async ({ targetUrl, database }) => {
    await withTempConfig(
      createConfig(targetUrl, database),
      async (cwd) => {
        const customPath = "reports/ci-result.json";

        // Execute real CLI with custom report path
        const result = await runCli(cwd, [
          "--report",
          customPath,
        ]);

        // Failed assertions must return exit code 1
        assert.equal(result.exitCode, 1);

        assert.match(
          result.stdout,
          /Overall Status: FAILED/
        );

        // Read the custom JSON report
        const reportPath = join(
          cwd,
          "reports",
          "ci-result.json"
        );

        const report = JSON.parse(
          await readFile(reportPath, "utf8")
        );

        // Overall report must show failure
        assert.equal(report.schemaVersion, 1);
        assert.equal(report.status, "failed");
        assert.equal(report.passed, false);
        assert.equal(report.totalScenarios, 1);

        // Verify actual scenario result
        const scenario = report.results[0];

        assert.equal(
          scenario.scenario,
          "duplicate-delivery"
        );

        assert.equal(scenario.status, "failed");
        assert.equal(scenario.passed, false);

        // Verify database mismatch was recorded
        const paymentAssertion = scenario.assertions.find(
          (item) => item.name === "paymentCount"
        );

        assert.ok(paymentAssertion);
        assert.equal(paymentAssertion.expected, 1);
        assert.equal(paymentAssertion.actual, 0);
        assert.equal(paymentAssertion.passed, false);

        // CLI should display the report path
        assert.match(
          result.stdout,
          /ci-result\.json/
        );
      }
    );
  });
});
