const webhookEvent = {
  eventId: "evt_104",
  type: "payment.success",
  paymentId: "pay_504",
  orderId: "order_126",
  amount: 1000,
};

async function sendWebhook() {
  const response = await fetch("http://127.0.0.1:3000/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(webhookEvent),
  });

  if (!response.ok) {
    throw new Error(`Webhook failed with status ${response.status}`);
  }

  const result = await response.json();

  console.log("Receiver response:", result);
}

async function main() {
  console.log("Sending 10 webhooks concurrently...");

  const requests = Array.from(
    { length: 10 },
    () => sendWebhook()
  );

  await Promise.all(requests);

  console.log("All requests completed.");
}

main().catch((error) => {
  console.error("Test failed:", error.message);
  process.exitCode = 1;
});