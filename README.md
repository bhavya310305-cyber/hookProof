
# HookProof

**A local-first CLI tool for testing webhook reliability and correctness.**

HookProof helps developers detect duplicate processing, race conditions, retry-handling problems, and webhook signature-validation issues before they reach production.

Instead of checking only HTTP responses, HookProof can also inspect MongoDB records and captured side effects to verify what happened after webhook delivery.

## Features

- **Duplicate Delivery Testing** — Send the same webhook repeatedly and check idempotent processing.
- **Concurrent Delivery Testing** — Send duplicate webhooks simultaneously to expose race conditions.
- **Retry Testing** — Simulate transient delivery failures and check recovery behavior.
- **Signature Validation Testing** — Test valid, invalid, and missing HMAC-SHA256 signatures.
- **MongoDB Observation** — Check database records and sample writes during a configurable observation window.
- **Side-Effect Capture** — Detect duplicate external actions, such as simulated email notifications.
- **JSON Reports** — Save structured test results for debugging and automation.
- **CI-Friendly Exit Codes** — Distinguish passed assertions, failed assertions, and execution errors.

## Requirements

- Node.js 20 or newer (Node.js 22 recommended)
- npm
- A locally running webhook receiver
- A locally accessible MongoDB instance for database-based scenarios

## Installation

### Install from npm

Install HookProof globally:

```bash
npm install -g @bhavyamittal/hookproof
```

Verify the installation:

```bash
hookproof --version
hookproof --help
```

The npm installation command requires the package to be published to the npm registry. If the release is not yet available, use the source installation method below.

### Install from Source (Local Development)

Clone the repository:

```bash
git clone https://github.com/bhavya310305-cyber/hookProof.git
cd hookProof
```

Install dependencies and register the CLI locally:

```bash
npm ci
npm link
```

Verify the installation:

```bash
hookproof --help
```

After installing or linking HookProof, run it from the directory of the application you want to test.

## Quick Start

### 1. Initialize Configuration

Open a terminal in the directory where you want your HookProof configuration and run:

```bash
hookproof init
```

This creates `hookproof.config.json` in the current directory.

An existing configuration file will **not** be overwritten.

### 2. Configure Your Application

Edit `hookproof.config.json` to match your local webhook receiver and MongoDB setup.

Example:

```json
{
  "targetUrl": "http://127.0.0.1:3000/webhook",
  "mongo": {
    "uri": "mongodb://127.0.0.1:27017",
    "database": "hookproof_learning",
    "collection": "payments"
  },
  "scenarios": {
    "duplicateDelivery": {
      "enabled": true,
      "deliveries": 3,
      "expectedCount": 1,
      "observation": {
        "windowMs": 500,
        "intervalMs": 100
      }
    },
    "concurrentDuplicate": {
      "enabled": true,
      "deliveries": 10,
      "repeats": 10,
      "expectedCount": 1
    },
    "retryAfterFailure": {
      "enabled": false,
      "maxAttempts": 2,
      "expectedCount": 1
    },
    "signatureValidation": {
      "enabled": false,
      "signingSecretEnv": "HOOKPROOF_SIGNING_SECRET",
      "expectedValidStatus": 200,
      "expectedInvalidStatus": 401,
      "expectedUnsignedStatus": 401,
      "verifyRejectedWrites": true
    }
  },
  "capture": {
    "enabled": false,
    "baseUrl": "http://127.0.0.1:4000",
    "kind": "email",
    "expectedCount": 1
  }
}
```

You can also refer to `hookproof.config.example.json` for a starter configuration.

### 3. Validate Your Configuration

Check configuration syntax, supported settings, and enabled scenarios without sending webhooks or connecting to MongoDB:

```bash
hookproof validate
```

Example output:

```text
HookProof configuration is valid!
Target: http://127.0.0.1:3000/webhook
Enabled scenarios: duplicateDelivery, concurrentDuplicate
```

### 4. Start Your Services

Make sure your local MongoDB instance and webhook receiver are running.

HookProof does not start your application's server or database automatically.

Your receiver must implement the behavior required by the scenarios you enable.

For example, signature-validation tests expect the receiver to verify signatures and reject invalid requests.

### 5. Run Reliability Tests

```bash
hookproof test
```

Example terminal output:

```text
HookProof - Webhook Reliability Tests
-----------------------------------
Target: http://127.0.0.1:3000/webhook
Running enabled scenarios...

[PASSED] duplicate-delivery
[PASSED] concurrent-duplicate
  Runs: 10, Failed: 0

JSON Report: .../.hookproof/reports/latest.json

-----------------------------------
Overall Status: PASSED
Total Scenarios: 2
```

### 6. Choose a Custom JSON Report Path (Optional)

```bash
hookproof test --report reports/ci-result.json
```

By default, HookProof writes the report to:

```text
.hookproof/reports/latest.json
```

## CLI Commands

| Command | Description |
|---|---|
| `hookproof init` | Create a starter configuration without overwriting an existing file |
| `hookproof validate` | Validate configuration without executing webhook tests |
| `hookproof test` | Run enabled reliability scenarios |
| `hookproof test --report <path>` | Save the JSON report at a custom path |
| `hookproof --help` | Display CLI help |
| `hookproof --version` | Display the installed version |

## Exit Codes

| Exit Code | Meaning |
|---|---|
| `0` | All enabled scenarios passed, or configuration validation succeeded |
| `1` | One or more scenario assertions failed |
| `3` | An execution, setup, or configuration error occurred |

These exit codes allow scripts and CI pipelines to detect failures.

**GitHub is not required** to run HookProof locally.

## Running HookProof's Own Tests

To run the tool's automated tests from the HookProof repository:

```bash
npm test
```

These are tests of **HookProof itself**, not a fixed collection of tests that every application must pass.

Some integration tests require a locally running MongoDB instance.

The repository also includes a GitHub Actions workflow that tests HookProof using Node.js 22 and MongoDB.

## Safety and Limitations

- HookProof currently sends webhooks only to local loopback addresses.
- Webhook delivery redirects are disabled.
- The MongoDB observer performs read-only queries, but **your application can still write to its own database** when processing test webhooks.
- Use development or isolated test environments, never production databases.
- Observation windows are bounded; writes occurring outside the configured window may not be detected.
- Optional retry, signature, and side-effect scenarios require compatible receiver behavior or supporting local services.
- Keep secrets out of committed configuration files. Use environment variables for signing secrets.

## Project Status

HookProof is an actively developed, CLI-first developer tool.

### Implemented in v0.1.0

- Webhook duplicate-delivery testing
- Concurrent duplicate-delivery testing
- Retry-after-failure testing
- HMAC-SHA256 signature-validation testing
- MongoDB observation
- Local side-effect capture
- Configuration generation and validation
- JSON reporting
- CLI exit codes for automation
- Automated tests
- GitHub Actions CI
- npm package distribution configuration

The v0.1.0 release focuses on providing a usable webhook reliability testing CLI.

### Planned Improvements

- Web dashboard for viewing test results
- Improved report visualization
- Additional webhook testing scenarios
- Enhanced developer experience and integrations

The dashboard is not part of the v0.1.0 CLI release.

## Contributing

Bug reports, suggestions, and contributions are welcome.

You can open an issue or submit a pull request through the GitHub repository:

https://github.com/bhavya310305-cyber/hookProof

## License

HookProof is licensed under the MIT License. See `LICENSE` for details.
