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

    // Step 1: Check whether the event was already processed
    const existingPayment = await Payment.findOne({
      eventId: event.eventId,
    });

    if (existingPayment) {
      return res.status(200).json({
        acknowledged: true,
        duplicate: true,
      });
    }

    // Artificial delay to make the race easier to reproduce
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Step 2: Insert if no existing record was found
    const payment = await Payment.create({
      eventId: event.eventId,
      paymentId: event.paymentId,
      orderId: event.orderId,
      amount: event.amount,
      status: "success",
    });

    console.log("Payment saved:", payment._id);

    return res.status(200).json({
      acknowledged: true,
      duplicate: false,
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

    app.listen(3002, "127.0.0.1", () => {
      console.log(
        "Webhook receiver running at http://127.0.0.1:3002"
      );
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
}

startServer();
