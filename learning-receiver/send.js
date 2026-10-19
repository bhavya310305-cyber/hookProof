const webhookEvent = {
  eventId: "evt_107",
  type: "payment.success",
  paymentId: "pay_507",
  orderId: "order_129",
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
  console.log("Sending first webhook...");
  await sendWebhook();

  console.log("Sending second webhook...");
  await sendWebhook();

  console.log("Sending third webhook...");
  await sendWebhook();
}


main().catch((error) => {
  console.error("Test failed:", error.message);
  process.exitCode = 1;
});