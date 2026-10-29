const path = require("path");

const User = require("./models/User");

require("dotenv").config({
    path: path.join(__dirname, ".env")
});

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const resumeRoutes = require("./resumeUpload");

const app = express();
const PORT = process.env.PORT || 3000;

// Allow requests from the frontend's Live Server address
app.use(cors({
    origin: "http://127.0.0.1:5500"
}));

// Read JSON sent by the frontend
app.use(express.json());

// Test route
app.get("/", (req, res) => {
    res.send("CareerConnect API is running!");
});

// Create an account and save it in MongoDB
app.post("/register", async (req, res) => {
    try {
        const { first_name, last_name, email, password } = req.body || {};

        if (
            typeof first_name !== "string" || !first_name.trim() ||
            typeof last_name !== "string" || !last_name.trim() ||
            typeof email !== "string" || !email.trim() ||
            typeof password !== "string" || password.length < 8
        ) {
            return res.status(400).json({
                message: "Fill in all fields. Password must have at least 8 characters."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(409).json({
                message: "An account with this email already exists."
            });
        }

        await User.create({
            first_name,
            last_name,
            email: normalizedEmail,
            password
        });

        return res.status(201).json({
            message: "Account created! You can now go to the sign-in page."
        });
    } catch (error) {
        return res.status(500).json({
            message: "Could not create the account."
        });
    }
});

// Check the email and password against MongoDB
app.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (
            typeof email !== "string" || !email.trim() ||
            typeof password !== "string" || !password
        ) {
            return res.status(400).json({
                message: "Email and password are required."
            });
        }

        const user = await User.findOne({
            email: email.trim().toLowerCase()
        });

        if (!user || user.password !== password) {
            return res.status(401).json({
                message: "Incorrect email or password."
            });
        }

        return res.json({
            message: `Welcome, ${user.first_name}!`,
            user: {
                id: user._id,
                first_name: user.first_name,
                last_name: user.last_name,
                email: user.email
            }
        });
    } catch (error) {
        return res.status(500).json({
            message: "Could not log in."
        });
    }
});

// Get a user's profile (without the password or the resume file itself)
app.get("/profile/:id", async (req, res) => {
    try {
        const user = await User.findById(req.params.id).select("-password -resume.data");
        res.json({ user });
    } catch (error) {
        res.status(500).json({ message: "Could not load the profile." });
    }
});

// Save a user's profile
app.put("/profile/:id", async (req, res) => {
    try {
        const profile = req.body || {};
        delete profile.password; // the password can't be changed from this page

        // First name, last name and email are mandatory
        const { first_name, last_name, email } = profile;

        if (
            typeof first_name !== "string" || !first_name.trim() ||
            typeof last_name !== "string" || !last_name.trim() ||
            typeof email !== "string" || !email.trim()
        ) {
            return res.status(400).json({
                message: "First name, last name and email are required."
            });
        }

        profile.first_name = first_name.trim();
        profile.last_name = last_name.trim();
        profile.email = email.trim().toLowerCase(); // same format as sign-up and login

        // "Java, HTML" -> ["Java", "HTML"]
        profile.skills = (profile.skills || "")
            .split(",")
            .map((skill) => skill.trim())
            .filter((skill) => skill !== "");

        const user = await User.findByIdAndUpdate(req.params.id, profile, { returnDocument: "after" })
            .select("-password -resume.data");

        res.json({ message: "Profile saved!", user });
    } catch (error) {
        res.status(500).json({ message: "Could not save the profile." });
    }
});

// Resume routes (upload, delete, open) are in resumeUpload.js
app.use("/profile", resumeRoutes);

// Connect to MongoDB before starting Express
async function startServer() {
    try {
        if (!process.env.MONGODB_URI) {
            throw new Error("MONGODB_URI is missing from backend/.env");
        }

        await mongoose.connect(process.env.MONGODB_URI, {
            dbName: "career_connect_dev"
        });

        console.log("Connected to MongoDB!");

        app.listen(PORT, () => {
            console.log(`Server running on http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error("Startup failed:", error.message);
        process.exit(1);
    }
}

startServer();