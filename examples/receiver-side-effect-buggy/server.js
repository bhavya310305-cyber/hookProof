const express = require("express");
const connectDB = require("./db");
const Payment = require("./models/payment");

const app = express();

app.use(express.json());

let emailCount = 0;

function sendConfirmationEmail(paymentId) {
  emailCount++;

  console.log(
    `Mock email sent for ${paymentId}. Total: ${emailCount}`
  );
}

app.post("/webhook", async (req, res) => {
  try {
    const event = req.body;

    let duplicate = false;

    // Step 1: Save the payment only once
    try {
      await Payment.create({
        eventId: event.eventId,
        paymentId: event.paymentId,
        orderId: event.orderId,
        amount: event.amount,
        status: "success",
      });

      console.log("Payment saved:", event.eventId);
    } catch (error) {
      if (error.code === 11000) {
        // MongoDB unique index blocked duplicate insert
        duplicate = true;
        console.log("Duplicate payment:", event.eventId);
      } else {
        throw error;
      }
    }

    // INTENTIONAL BUG:
    // Email action runs for EVERY webhook delivery,
    // even when the payment is a duplicate.
    const captureResponse = await fetch(
      "http://127.0.0.1:4000/capture",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId: event.eventId,
          kind: "email",
          details: {
            template: "payment-confirmation",
            paymentId: event.paymentId,
          },
        }),
        signal: AbortSignal.timeout(5000),
      }
    );

    if (!captureResponse.ok) {
      throw new Error(
        `Capture server returned ${captureResponse.status}`
      );
    }

    console.log("Email action captured:", event.eventId);

    return res.status(200).json({
      acknowledged: true,
      duplicate,
    });
  } catch (error) {
    console.error("Webhook error:", error.message);

    return res.status(500).json({
      error: "Failed to process webhook",
    });
  }
});

app.get("/__probe/state", async (req, res) => {
  const { eventId } = req.query;
  const paymentCount = await Payment.countDocuments({ eventId });
  res.json({ paymentCount, emailCount });
});

app.post("/__probe/reset", (req, res) => {
  emailCount = 0;
  res.json({ ok: true });
});

async function startServer() {
  try {
    await connectDB();

    // Wait for MongoDB indexes to be initialized
    await Payment.init();

    console.log("Payment indexes initialized!");

    app.listen(3003, "127.0.0.1", () => {
      console.log(
        "Webhook receiver running at http://127.0.0.1:3003"
      );
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
}

startServer();
