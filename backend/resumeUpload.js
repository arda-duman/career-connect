const express = require("express");
const multer = require("multer");
const User = require("./models/User");
 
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
 
// upload or replace the resume
router.put("/:id/resume", (req, res) => {
    upload.single("resume")(req, res, async (error) => {
        // File is over 5 MB
        if (error && error.code === "LIMIT_FILE_SIZE") {
            return res.status(400).json({ message: "This file is too large. Resumes must be 5 MB or smaller." });
        }

        // Any other upload problem
        if (error) {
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
                data: req.file.buffer,
                uploaded_at: new Date()
            };

            // Replaces the old resume, so only the newest one is linked to the user
            await User.findByIdAndUpdate(req.params.id, { resume });
            res.json({
                message: "Resume uploaded.",
                file_name: resume.file_name,
                uploaded_at: resume.uploaded_at
            });
        } catch (error) {
            res.status(500).json({ message: "Could not save the resume." });
        }
    });
});
 
// delete the resume
router.delete("/:id/resume", async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.params.id, { $unset: { resume: "" } });
        res.json({ message: "Your resume was deleted." });
    } catch (error) {
        res.status(500).json({ message: "Could not delete the resume." });
    }
});
// open the resume
router.get("/:id/resume", async (req, res) => {
    try {
        const user = await User.findById(req.params.id).select("resume");

        if (!user || !user.resume || !user.resume.data) {
            return res.status(404).json({ message: "No resume found." });
        }

        res.set("Content-Type", user.resume.content_type);
        res.set("Content-Disposition", `inline; filename="${user.resume.file_name}"`);
        res.send(user.resume.data);
    } catch (error) {
        res.status(500).json({ message: "Could not open the resume." });
    }
});
 
module.exports = router;