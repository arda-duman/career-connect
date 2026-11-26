const path = require("path");

const User = require("./models/User");
const { hashPassword, verifyPassword, isHashed } = require("./passwords");
const jobPostingRoutes = require("./job_postings");
const session = require("express-session");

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

// Session middleware
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", maxAge: 1000 * 60 * 60 }
}));

// Register job posting routes
app.use("/job-postings", jobPostingRoutes);

// Register notification routes (the bell on every signed-in page)
app.use("/notifications", require("./notificationRoutes"));

// Test route
app.get("/", (req, res) => {
    res.send("CareerConnect API is running!");
});

// Create an account and save it in MongoDB
app.post("/register", async (req, res) => {
    try {
        const { first_name, last_name, email, password, company_name } = req.body || {};

        // "seeker" or "recruiter". Anything else (or nothing) makes a job seeker account.
        const role = req.body && req.body.role === "recruiter" ? "recruiter" : "seeker";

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

        // Recruiters must say which company they hire for
        if (role === "recruiter" && (typeof company_name !== "string" || !company_name.trim())) {
            return res.status(400).json({
                message: "Enter the name of the company you're hiring for."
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

        // Save a hash of the password, never the password itself
        await User.create({
            first_name,
            last_name,
            email: normalizedEmail,
            password: await hashPassword(password),
            role,
            company_name: role === "recruiter" ? company_name.trim() : undefined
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

        if (!user || !(await verifyPassword(password, user.password))) {
            return res.status(401).json({
                message: "Incorrect email or password."
            });
        }

        // Accounts made before hashing still have a plain-text password:
        // replace it with a hash now that we know it's correct
        if (!isHashed(user.password)) {
            await User.updateOne(
                { _id: user._id },
                { password: await hashPassword(password) }
            );
        }

        await new Promise((resolve, reject) => {
          req.session.regenerate((err) => (err ? reject(err) : resolve()));
        });
        req.session.userId = String(user._id);
        req.session.role = user.role || "seeker";
        
        return res.json({
            message: `Welcome, ${user.first_name}!`,
            user: {
                id: user._id,
                first_name: user.first_name,
                last_name: user.last_name,
                email: user.email,
                // Older accounts have no role saved, so they count as job seekers
                role: user.role || "seeker",
                company_name: user.company_name || ""
            }
        });
    } catch (error) {
        return res.status(500).json({
            message: "Could not log in."
        });
    }
});
app.use("/job-postings", require("./job_postings"));

// ===== Job applications (Feature 3) =====
const Application = require("./models/Application");
const JobPosting = require("./models/job_posting");
const { onNewApplication, onStatusChange, startReminderSchedule } = require("./notification_triggers");
const isObjectId = (v) => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);

// Applications stay open through the whole deadline day.
const isPastDeadline = (job) =>
  job.deadline && Date.now() >= new Date(job.deadline).getTime() + 24 * 60 * 60 * 1000;

// Submit an application.
// Body: { userId, jobId, coverLetter, answers: ["yes", "3", ...] }
// jobId is the posting's _id; answers[i] answers screeningQuestions[i].
app.post("/applications", async (req, res) => {
  try {
    const { userId, jobId, coverLetter = "", answers = [] } = req.body;

    const user = isObjectId(userId) ? await User.findById(userId) : null;
    if (!user) {
      return res.status(401).json({ message: "Please sign in before applying." });
    }

    const job = isObjectId(jobId) ? await JobPosting.findById(jobId) : null;
    if (!job || job.status !== "published") {
      return res.status(404).json({ message: "This job posting was not found." });
    }
    if (isPastDeadline(job)) {
      return res.status(400).json({ message: "The deadline for this job has passed." });
    }

    const existing = await Application.findOne({ job: job._id, applicant: user._id });
    if (existing) {
      return res.status(409).json({
        message: `You have already applied to this job (${existing.applicationId}).`,
      });
    }

    // Check every screening question.
    const savedAnswers = [];
    for (const [i, question] of (job.screeningQuestions || []).entries()) {
      const answer = String(answers[i] ?? "").trim();

      if (!answer && question.required) {
        return res.status(400).json({ message: `Please answer: "${question.text}"` });
      }
      if (answer && question.type === "yesno" && !["yes", "no"].includes(answer)) {
        return res.status(400).json({ message: `"${question.text}" must be yes or no.` });
      }
      if (answer && question.type === "number" && Number.isNaN(Number(answer))) {
        return res.status(400).json({ message: `"${question.text}" must be a number.` });
      }
      savedAnswers.push({ question: question.text, answer });
    }

    // Cover letter follows the posting's setting: required / optional / off.
    const coverSetting = (job.documents && job.documents.coverLetter) || "optional";
    const letter = coverSetting === "off" ? "" : String(coverLetter).trim();
    if (coverSetting === "required" && !letter) {
      return res.status(400).json({ message: "A cover letter is required for this job." });
    }

    const application = await Application.create({
      job: job._id,
      applicant: user._id,
      coverLetter: letter,
      answers: savedAnswers,
    });
    
    // Tell the recruiter (never blocks the application)
    await onNewApplication(job, application, user);

    res.status(201).json({
      message: "Your application was submitted.",
      application: {
        applicationId: application.applicationId,
        status: application.status,
        submittedAt: application.createdAt,
        job: { title: job.title, company: job.company },
      },
    });
  } catch (error) {
    // Two submits at the same moment: the unique index stops the second one.
    if (error.code === 11000) {
      return res.status(409).json({ message: "You have already applied to this job." });
    }
    console.error(error);
    res.status(500).json({ message: "Could not submit your application." });
  }
});

// All applications of one user, newest first.
app.get("/applications/user/:userId", async (req, res) => {
  try {
    if (!isObjectId(req.params.userId)) {
      return res.status(400).json({ message: "Invalid user." });
    }
    const applications = await Application.find({ applicant: req.params.userId })
      .sort({ createdAt: -1 })
      .populate("job", "title company location postingId");

    res.json({ applications });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not load your applications." });
  }
});

// Undo (withdraw) an application, so the job shows up again in Current job postings
// and the seeker can apply to it again. The application is deleted, because a user
// can only have one application per job (unique index on job + applicant).
// Only allowed while the employer hasn't replied yet; after that, their decision stays.
// Body: { userId }
const UNDO_ALLOWED = ["Applied", "Under Review"];

app.delete("/applications/:id", async (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!isObjectId(userId)) {
      return res.status(401).json({ message: "Please sign in to undo an application." });
    }

    const application = isObjectId(req.params.id)
      ? await Application.findById(req.params.id)
      : null;
    if (!application) {
      return res.status(404).json({ message: "Application not found." });
    }

    if (String(application.applicant) !== userId) {
      return res.status(403).json({ message: "You can only undo your own applications." });
    }

    if (!UNDO_ALLOWED.includes(application.status)) {
      return res.status(409).json({
        message: `This application can't be undone because the employer already replied (${application.status}).`,
      });
    }

    await Application.deleteOne({ _id: application._id });
    res.json({
      message: `Application ${application.applicationId} was undone.`,
      applicationId: application.applicationId,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not undo the application." });
  }
});

// Changing an application's status is done by the recruiter dashboard with
// PATCH /job-postings/:id/applications/:applicationId (in job_postings.js),
// which also checks that the recruiter owns the posting.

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
        delete profile.role;     // nor can the account type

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

        // Recruiters can update their company name from the profile page
        if (typeof profile.company_name === "string") {
            profile.company_name = profile.company_name.trim();
        }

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
        
        // Deadline reminders: check now, then every 6 hours
        startReminderSchedule();
    } catch (error) {
        console.error("Startup failed:", error.message);
        process.exit(1);
    }
}

startServer();