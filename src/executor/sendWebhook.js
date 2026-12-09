import { signWebhookBody } from "../security/signWebhookBody.js";

export class UnsafeWebhookUrlError extends Error {
  constructor(message) {
    super(message);

    this.name = "UnsafeWebhookUrlError";
    this.code = "UNSAFE_WEBHOOK_URL";
  }
}

function validateLocalWebhookUrl(url) {
  if (typeof url !== "string" || !url.trim()) {
    throw new UnsafeWebhookUrlError(
      "Webhook URL must be a non-empty string"
    );
  }

  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeWebhookUrlError(
      "Invalid webhook URL"
    );
  }

  if (
    parsed.protocol !== "http:" &&
    parsed.protocol !== "https:"
  ) {
    throw new UnsafeWebhookUrlError(
      "Webhook URL must use HTTP or HTTPS"
    );
  }

  const allowedHosts = [
    "127.0.0.1",
    "localhost",
    "[::1]",
  ];

  if (!allowedHosts.includes(parsed.hostname)) {
    throw new UnsafeWebhookUrlError(
      "Webhook URL must point to localhost"
    );
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeWebhookUrlError(
      "Webhook URL must not contain credentials"
    );
  }
}


export async function sendWebhook(url, event, options = {}) {
  // Keep existing local-only URL protection
  validateLocalWebhookUrl(url);

  // Serialize the body exactly once
  const body = JSON.stringify(event);

  const headers = {
    "Content-Type": "application/json",
  };

  // Add HMAC signature only when a secret is provided
  if (options.signingSecret !== undefined) {
    headers["X-HookProof-Signature"] = signWebhookBody(
      body,
      options.signingSecret
    );
  }

  const response = await fetch(url, {
    method: "POST",
    headers,

    // Send exactly the body that was signed
    body,

    // Never follow HTTP redirects
    redirect: "manual",

    signal: AbortSignal.timeout(5000),
  });

  return {
    status: response.status,
    ok: response.ok,
  };
}
