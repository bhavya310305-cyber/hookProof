export async function sendWebhook(url, event) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(5000),
  });

  return {
    status: response.status,
    ok: response.ok,
  };
}
