
function validateCaptureBaseUrl(captureBaseUrl) {
  if (
    typeof captureBaseUrl !== "string" ||
    !captureBaseUrl.trim()
  ) {
    throw new Error(
      "Capture Server URL must be a non-empty string"
    );
  }

  let parsed;

  try {
    parsed = new URL(captureBaseUrl);
  } catch {
    throw new Error("Invalid Capture Server URL");
  }

  // Only HTTP and HTTPS are supported
  if (
    parsed.protocol !== "http:" &&
    parsed.protocol !== "https:"
  ) {
    throw new Error(
      "Capture Server URL must use HTTP or HTTPS"
    );
  }

  // Capture Server must run locally
  const allowedHosts = [
    "127.0.0.1",
    "localhost",
    "[::1]",
  ];

  if (!allowedHosts.includes(parsed.hostname)) {
    throw new Error(
      "Capture Server URL must point to localhost"
    );
  }

  // Do not allow embedded credentials
  if (parsed.username || parsed.password) {
    throw new Error(
      "Capture Server URL must not contain credentials"
    );
  }

  return parsed;
}

export async function countCapturedActions({
  captureBaseUrl,
  eventId,
  kind,
}) {
  // Validate BEFORE making a network request
  const baseUrl = validateCaptureBaseUrl(
    captureBaseUrl
  );

  const url = new URL("/captures", baseUrl);

  url.searchParams.set("eventId", eventId);

  // Ask the local Capture Server for recorded actions
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    throw new Error(
      `Capture Server returned HTTP ${response.status}`
    );
  }

  const data = await response.json();

  if (!Array.isArray(data.captures)) {
    throw new Error("Invalid Capture Server response");
  }

  // Count only the requested type of side effect
  return data.captures.filter(
    (capture) => capture.kind === kind
  ).length;
}
