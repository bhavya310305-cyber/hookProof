const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
    eventId: {
        type: String,
        required: true,
        unique: true
    },

    paymentId: {
        type: String,
        required: true,
    },

    orderId: {
        type: String,
        required: true,
    },

    amount: {
        type: Number,
        required: true,
    },

    status: {
        type: String,
        default: "success",
    },
});

module.exports = mongoose.model("Payment",paymentSchema);