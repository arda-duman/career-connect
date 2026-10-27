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
        if (error) {
            return res.status(400).json({ message: "This file is too large. Resumes must be 5 MB or smaller." });
        }
 
        if (!req.file) {
            return res.status(400).json({ message: "Please upload a PDF or Word document." });
        }
 
        const resume = {
            file_name: req.file.originalname,
            content_type: req.file.mimetype,
            data: req.file.buffer
        };
 
        await User.findByIdAndUpdate(req.params.id, { resume });
        res.json({ message: "Resume uploaded.", file_name: resume.file_name });
    });
});
 
// delete the resume
router.delete("/:id/resume", async (req, res) => {
    await User.findByIdAndUpdate(req.params.id, { $unset: { resume: "" } });
    res.json({ message: "Your resume was deleted." });
});
 
// open the resume
router.get("/:id/resume", async (req, res) => {
    const user = await User.findById(req.params.id);
 
    if (!user || !user.resume || !user.resume.data) {
        return res.status(404).send("No resume found.");
    }
 
    res.set("Content-Type", user.resume.content_type);
    res.send(user.resume.data);
});
 
module.exports = router;
 