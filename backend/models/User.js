const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    first_name: { type: String, required: true, trim: true },
    last_name: { type: String, required: true, trim: true },
    email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true
    },
    password: { type: String, required: true, minlength: 8 },

    // Account type. Accounts made before this field existed count as job seekers.
    role: {
        type: String,
        enum: ["seeker", "recruiter"],
        default: "seeker"
    },

    // Recruiters only: the company they hire for
    company_name: { type: String, trim: true, maxlength: 150 },

    // Profile fields
    phone: String,
    location: String,
    headline: String,
    pref_work_arrangement: String,
    employment_type: String,
    bio: String,
    skills: [String],
    education: String,
    experience: String,
    portfolio: String,

    // Resume
    resume: {
        file_name: String,
        content_type: String,
        data: Buffer
    }
});

module.exports = mongoose.model("User", userSchema);
