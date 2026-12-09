#!/usr/bin/env node

import { Command } from "commander";

import { loadConfig } from "../config/loadConfig.js";
import { runScenarios } from "../runner/runScenarios.js";
import { initConfig } from "../config/initConfig.js";
import { createRequire } from "node:module";
import { writeJsonReport } from "../reporters/writeJsonReport.js";

const require = createRequire(import.meta.url);
const { version } = require("../../package.json");
const program = new Command();

program
  .name("hookproof")
  .description("A webhook reliability testing tool")
  .version(version);

program
  .command("init")
  .description("Create a starter HookProof configuration")
  .action(async () => {
    try {
      const configPath = await initConfig();

      console.log("HookProof configuration created!");
      console.log(`File: ${configPath}`);
      console.log(
        "Edit the configuration to match your webhook receiver and MongoDB.",
      );
    } catch (error) {
      console.error(`ERROR: ${error.message}`);
      process.exitCode = 3;
    }
  });

program
  .command("validate")
  .description("Validate configuration without running tests")
  .action(async () => {
    try {
      const config = await loadConfig();

      const enabledScenarios = Object.entries(
        config.scenarios
      )
        .filter(([, scenario]) => scenario.enabled === true)
        .map(([name]) => name);

      if (enabledScenarios.length === 0) {
        throw new Error(
          "At least one scenario must be enabled."
        );
      }

      console.log("HookProof configuration is valid!");
      console.log(`Target: ${config.targetUrl}`);
      console.log(
        `Enabled scenarios: ${enabledScenarios.join(", ")}`
      );

      process.exitCode = 0;
    } catch (error) {
      console.error(
        `Configuration error: ${
          error instanceof Error ? error.message : String(error)
        }`
      );

      process.exitCode = 3;
    }
  });

program
  .command("test")
  .description("Run configured webhook reliability tests")
  .option(
    "--report <path>",
    "Path for the JSON report",
    ".hookproof/reports/latest.json",
  )
  .action(async (options) => {
    try {
      console.log("\nHookProof - Webhook Reliability Tests");
      console.log("-----------------------------------");

      // Step 1: Load and validate configuration
      const config = await loadConfig();

      console.log(`Target: ${config.targetUrl}`);
      console.log("Running enabled scenarios...\n");

      // Step 2: Execute configured scenarios
      const result = await runScenarios(config);

      // Step 3: Display individual scenario results
      for (const scenario of result.results) {
        const status = scenario.status.toUpperCase();

        console.log(`[${status}] ${scenario.scenario}`);

        // Display failed assertions
        if (Array.isArray(scenario.assertions)) {
          for (const assertion of scenario.assertions) {
            if (!assertion.passed) {
              console.log(
                `  FAIL: ${assertion.name} ` +
                  `(expected: ${assertion.expected}, ` +
                  `actual: ${assertion.actual})`,
              );
            }
          }
        }

        // Display concurrent testing summary
        if (scenario.summary) {
          console.log(
            `  Runs: ${scenario.summary.totalRuns}, ` +
              `Failed: ${scenario.summary.failedRuns}`,
          );
        }
        // Display execution errors with helpful guidance
        if (scenario.error) {
          console.log(`  Error: ${scenario.error.message}`);

          if (scenario.error.message === "fetch failed") {
            console.log(
              "  Tip: Check that your local webhook receiver " +
                "and any enabled capture service are running.",
            );
            console.log(`  Configured target: ${config.targetUrl}`);
          }
        }
      }

      // Save the complete structured test result
      const reportPath = await writeJsonReport(result, options.report);

      console.log(`\nJSON Report: ${reportPath}`);

      // Step 4: Display overall result
      console.log("\n-----------------------------------");
      console.log(`Overall Status: ${result.status.toUpperCase()}`);
      console.log(`Total Scenarios: ${result.totalScenarios}`);

      // Step 5: Set process exit code
      if (result.status === "passed") {
        process.exitCode = 0;
      } else if (result.status === "failed") {
        process.exitCode = 1;
      } else {
        process.exitCode = 3;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      console.error("\nHookProof execution error:", message);

      if (message.startsWith("HookProof configuration file not found:")) {
        console.error(
          "\nTip: Run `hookproof init` to create a starter configuration.",
        );
      }

      process.exitCode = 3;
    }
  });

// Wait for asynchronous CLI commands to complete
await program.parseAsync(process.argv);
