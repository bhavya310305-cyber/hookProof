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
  const event = req.body;
  let duplicate = false;

  try {
    try {
      await Payment.create({
        eventId: event.eventId,
        paymentId: event.paymentId,
        orderId: event.orderId,
        amount: event.amount,
        status: "success",
      });

      console.log("Payment saved successfully");

      // Only send the email for a newly created record
      sendConfirmationEmail(event.paymentId);

    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.eventId) {
        duplicate = true;
        console.log("Duplicate event detected");
      } else {
        throw error;
      }
    }

    return res.status(200).json({
      acknowledged: true,
      duplicate,
      emailCount,
    });

  } catch (error) {
    console.error("Error:", error.message);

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

    app.listen(3000, "127.0.0.1", () => {
      console.log(
        "Webhook receiver running at http://127.0.0.1:3000"
      );
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
}

startServer();
