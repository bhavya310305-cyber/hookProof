
import test from "node:test";
import assert from "node:assert/strict";

import {
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";

import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { writeJsonReport } from "../src/reporters/writeJsonReport.js";

// Test 1: JSON report is saved correctly
test("JSON reporter saves structured test results", async () => {
  const folder = await mkdtemp(
    join(tmpdir(), "hookproof-report-")
  );

  try {
    const outputPath = join(
      folder,
      "reports",
      "latest.json"
    );

    const result = {
      status: "passed",
      passed: true,
      totalScenarios: 1,
      results: [
        {
          scenario: "duplicate-delivery",
          status: "passed",
          passed: true,
        },
      ],
      finishedAt: new Date().toISOString(),
    };

    const savedPath = await writeJsonReport(
      result,
      outputPath
    );

    assert.equal(savedPath, resolve(outputPath));

    const content = await readFile(savedPath, "utf8");
    const report = JSON.parse(content);

    assert.equal(report.schemaVersion, 1);
    assert.equal(report.status, "passed");
    assert.equal(report.passed, true);
    assert.equal(report.totalScenarios, 1);

    assert.deepEqual(report.results, result.results);

    assert.ok(
      !Number.isNaN(Date.parse(report.generatedAt))
    );
  } finally {
    await rm(folder, {
      recursive: true,
      force: true,
    });
  }
});

// Test 2: latest.json is overwritten on the next run
test("JSON reporter overwrites previous reports", async () => {
  const folder = await mkdtemp(
    join(tmpdir(), "hookproof-report-")
  );

  try {
    const outputPath = join(folder, "latest.json");

    await writeJsonReport(
      {
        status: "passed",
        passed: true,
        results: [{ scenario: "old-scenario" }],
      },
      outputPath
    );

    await writeJsonReport(
      {
        status: "failed",
        passed: false,
        results: [{ scenario: "new-scenario" }],
      },
      outputPath
    );

    const report = JSON.parse(
      await readFile(outputPath, "utf8")
    );

    assert.equal(report.status, "failed");
    assert.equal(report.passed, false);

    assert.deepEqual(report.results, [
      { scenario: "new-scenario" },
    ]);
  } finally {
    await rm(folder, {
      recursive: true,
      force: true,
    });
  }
});

// Test 3: Invalid report input is rejected
test("JSON reporter rejects invalid result objects", async () => {
  for (const invalidResult of [
    null,
    undefined,
    "invalid",
    123,
    [],
  ]) {
    await assert.rejects(
      writeJsonReport(invalidResult),
      /Report result must be an object/
    );
  }
});
