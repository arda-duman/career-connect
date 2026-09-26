const express = require("express");
const cors = require("cors");

const app = express();
const PORT = 3000;
app.use(cors({
    origin: "http://127.0.0.1:5500"
}));

// Allows our server to receive JSON data
app.use(express.json());


// Test route
app.get("/", (req, res) => {
    res.send("CareerConnect API is running!");
});

//Registration route
app.post("/register",(req,res) => {
    console.log(req.body);
    res.json({
        message: "Registration received."
    })
})

// Start server
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});