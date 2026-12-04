const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const User = require("./models/User");
const Application = require("./models/Application");
const JobPosting = require("./models/job_posting");
const { requireAuth, requireSelf } = require("./auth");
 
const router = express.Router();
 
// Accept only PDF and Word files, up to 5 MB
const allowedTypes = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];
 
const upload = multer({
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        callback(null, allowedTypes.includes(file.mimetype));
    }
});
 
// upload or replace the signed-in user's resume (:id must be their own ID)
router.put("/:id/resume", requireAuth, requireSelf("id"), (req, res) => {
   upload.single("resume")(req, res, async (uploadError) => {
        // File is over 5 MB
        if (uploadError && uploadError.code === "LIMIT_FILE_SIZE") {
            return res.status(400).json({ message: "This file is too large. Resumes must be 5 MB or smaller." });
        }

        // Any other upload problem
        if (uploadError) {
            return res.status(400).json({ message: "Could not upload the resume." });
        }

        // No file, or not a PDF/Word file (rejected by fileFilter)
        if (!req.file) {
            return res.status(400).json({ message: "Please upload a PDF or Word document." });
        }

        try {
            const resume = {
                file_name: req.file.originalname,
                content_type: req.file.mimetype,
                data: req.file.buffer
            };

            await User.findByIdAndUpdate(req.user.id, { resume });
            res.json({ message: "Resume uploaded.", file_name: resume.file_name });
        } catch (error) {
            res.status(500).json({ message: "Could not save the resume." });
        }
    });
});
 
// delete the signed-in user's resume
router.delete("/:id/resume", requireAuth, requireSelf("id"), async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.user.id, { $unset: { resume: "" } });
        res.json({ message: "Your resume was deleted." });
    } catch (error) {
        res.status(500).json({ message: "Could not delete the resume." });
    }
});
// Who can open a resume: its owner, or a recruiter the person applied to
// (one of the recruiter's postings has an application from them).
async function canOpenResume(viewer, ownerId) {
    if (viewer.id === ownerId) return true;
    if (viewer.role !== "recruiter") return false;
    const jobIds = await Application.distinct("job", { applicant: ownerId });
    if (jobIds.length === 0) return false;
    return Boolean(await JobPosting.exists({ _id: { $in: jobIds }, createdBy: viewer.id }));
}

// open the resume
router.get("/:id/resume", requireAuth, async (req, res) => {
    try {
        const ownerId = req.params.id;
        if (!mongoose.isValidObjectId(ownerId)) {
            return res.status(404).json({ message: "No resume found." });
        }
        if (!(await canOpenResume(req.user, ownerId))) {
            return res.status(403).json({ message: "You can't open this resume." });
        }

        const user = await User.findById(ownerId).select("resume");

        if (!user || !user.resume || !user.resume.data) {
            return res.status(404).json({ message: "No resume found." });
        }

        res.set("Content-Type", user.resume.content_type);
        // Keep only safe characters, so a file name can't break the header
        const safeName = String(user.resume.file_name || "resume").replace(/[^\w.\- ]/g, "_");
        res.set("Content-Disposition", `inline; filename="${safeName}"`);
        res.send(user.resume.data);
    } catch (error) {
        res.status(500).json({ message: "Could not open the resume." });
    }
});
 
module.exports = router;
 