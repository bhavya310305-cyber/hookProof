const express = require("express");
const connectDB = require("./db");
const Payment = require("./models/payment");

const app = express();

app.use(express.json());

app.post("/webhook", async (req, res) => {
  try {
    const event = req.body;

    console.log("Webhook received:", event);

    // Check whether this payment already exists
    const existingPayment = await Payment.findOne({
      paymentId: event.paymentId,
    });

    // If found, skip creating another record
    if (existingPayment) {
      console.log("Duplicate detected! Skipping...");

      return res.status(200).json({
        acknowledged: true,
        duplicate: true,
      });
    }

    // Otherwise, create a new payment record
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
    console.error("Error:", error.message);

    return res.status(500).json({
      error: "Failed to process webhook",
    });
  }
});

async function startServer() {
  await connectDB();

  app.listen(3000, "127.0.0.1", () => {
    console.log(
      "Webhook receiver running at http://127.0.0.1:3000"
    );
  });
}

startServer();