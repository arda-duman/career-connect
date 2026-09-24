const express = require("express");

const app = express();
const PORT = 3000;

// Allows our server to receive JSON data
app.use(express.json());

// Test route
app.get("/", (req, res) => {
    res.send("CareerConnect API is running!");
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});