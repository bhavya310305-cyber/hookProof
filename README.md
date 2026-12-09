# HookProof

**A local-first CLI tool for testing webhook reliability and correctness.**

HookProof helps developers identify duplicate processing, race conditions, retry handling problems, and webhook signature validation issues before they reach production.

Instead of checking only HTTP responses, HookProof can also inspect MongoDB records and captured side effects to verify what actually happened after webhook delivery.

## Features

- **Duplicate Delivery Testing** — Send the same webhook repeatedly and verify idempotent processing.
- **Concurrent Delivery Testing** — Deliver duplicate webhooks simultaneously to expose race conditions.
- **Retry Testing** — Simulate transient failures and check retry behavior.
- **Signature Validation Testing** — Test valid, invalid, and missing HMAC-SHA256 signatures.
- **MongoDB Observation** — Inspect database records and monitor writes during an observation window.
- **Side-Effect Capture** — Detect duplicate external actions such as simulated email notifications.
- **JSON Reports** — Save structured results for debugging and automation.
- **CI-Friendly Exit Codes** — Integrate webhook reliability checks into automated workflows.

## Requirements

- Node.js 20 or newer (Node.js 22 recommended)
- A locally running webhook receiver
- A locally accessible MongoDB instance
- npm

## Installation

HookProof is currently available through its source repository. It has not yet been published to the npm registry.

Clone the repository:

```bash
git clone https://github.com/bhavya310305-cyber/hookProof.git
cd hookProof
```

Install dependencies and make the CLI available locally:

```bash
npm ci
npm link
```

Verify installation:

```bash
hookproof --help
```

## Quick Start

### 1. Initialize configuration

Open a terminal in the project you want to test and run:

```bash
hookproof init
```

This creates a `hookproof.config.json` file in the current directory.

Existing configuration files are never overwritten.

### 2. Configure your application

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

You can also reference `hookproof.config.example.json` for a starter configuration.

### 3. Start your services

Ensure your local MongoDB instance and webhook receiver are running.

The receiver must implement the webhook behavior you want to test. HookProof does not automatically start the application's server or database.

### 4. Run reliability tests

```bash
hookproof test
```

Example terminal result:

```text
HookProof - Webhook Reliability Tests
-----------------------------------
[PASSED] duplicate-delivery
[PASSED] concurrent-duplicate
  Runs: 10, Failed: 0

Overall Status: PASSED
Total Scenarios: 2
```

### 5. Generate a custom JSON report

```bash
hookproof test --report reports/ci-result.json
```

By default, HookProof saves reports to:

```text
.hookproof/reports/latest.json
```

## CLI Commands

| Command | Description |
|---|---|
| `hookproof init` | Create a starter configuration |
| `hookproof test` | Run enabled reliability scenarios |
| `hookproof test --report <path>` | Save results to a custom JSON path |
| `hookproof --help` | Display CLI help |
| `hookproof --version` | Display the installed version |

## Exit Codes

| Exit code | Meaning |
|---|---|
| `0` | All enabled scenarios passed |
| `1` | One or more test assertions failed |
| `3` | An execution or configuration error occurred |

These exit codes help automated pipelines determine whether the tested webhook implementation is reliable.

## Automated Testing

To run HookProof's own automated test suite:

```bash
npm test
```

The repository includes unit and integration tests for the webhook delivery engine, observers, assertions, scenarios, CLI, and reporting functionality.

Some integration tests require a local MongoDB instance.

The project also uses GitHub Actions to run its automated tests with Node.js and MongoDB.

## Safety and Limitations

- HookProof currently supports local webhook testing against loopback addresses.
- Webhook delivery redirects are disabled.
- The MongoDB observer uses read-only database queries.
- The application being tested can still write to its own database when processing test webhooks.
- Tests should run against development or isolated test environments, not production databases.
- Observation windows are bounded and cannot guarantee detection of writes occurring outside the configured window.
- Some scenarios require receiver-specific behavior or configuration, including retries and signature verification.

## Project Status

HookProof is under active development.

The core testing engine, configuration system, CLI, JSON reporting, and automated CI testing are implemented. Developer experience, packaging, documentation, and additional reporting capabilities are being improved.

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.
