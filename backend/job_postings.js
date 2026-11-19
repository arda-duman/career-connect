const express = require("express");
const mongoose = require("mongoose");
const JobPosting = require("./models/job_posting");
const Counter = require("./models/Counter");

const router = express.Router();

function formatPostingId(number) {
  return "A-" + String(number).padStart(9, "0");
}

// Copies only the fields a page is allowed to set.
// postingNumber, postingId and status are always set by the server.
function pickFields(body) {
  const salary = body.salary || {};
  const documents = body.documents || {};
  const toNumber = (value) => (value === "" || value == null ? undefined : Number(value));

  return {
    title: body.title,
    company: body.company,
    location: body.location,
    workplace: body.workplace,
    employmentType: body.employmentType,
    salary: {
      min: toNumber(salary.min),
      max: toNumber(salary.max),
      period: salary.period,
    },
    description: body.description,
    requirements: body.requirements,
    screeningQuestions: Array.isArray(body.screeningQuestions)
      ? body.screeningQuestions.filter((q) => q && q.text && q.text.trim())
      : [],
    documents: {
      cv: documents.cv,
      coverLetter: documents.coverLetter,
      transcript: documents.transcript,
    },
    contactEmail: body.contactEmail,
    deadline: body.deadline || undefined,
    createdBy: body.createdBy || undefined,
  };
}

// True only when the posting was created by this user.
// Postings saved before createdBy existed have no owner, so nobody can edit them.
function isOwner(posting, userId) {
  return Boolean(posting.createdBy && userId) && String(posting.createdBy) === String(userId);
}

// Turns a failed save into a message the page can show
function sendSaveError(res, error) {
  if (error.name === "ValidationError") {
    const first = Object.values(error.errors)[0];
    return res.status(400).json({ message: first.message });
  }
  if (error.name === "CastError") {
    return res.status(400).json({ message: "Some of the information sent is not valid." });
  }
  console.error(error);
  res.status(500).json({ message: "Could not save the posting. Please try again." });
}

// POST /job-postings
// Body: the posting fields, plus action: "draft" or "publish".
// Send id to update a draft saved earlier instead of creating a new one.
router.post("/", async (req, res) => {
  try {
    const publishing = req.body.action === "publish";
    let posting;

    if (req.body.id) {
      posting = await JobPosting.findById(req.body.id);
      if (!posting) {
        return res.status(404).json({ message: "That draft no longer exists." });
      }
      if (!isOwner(posting, req.body.createdBy)) {
        return res.status(403).json({ message: "You can only edit your own postings." });
      }
      if (posting.status === "published") {
        return res.status(409).json({ message: "This posting is already published." });
      }
      posting.set(pickFields(req.body));
    } else {
      posting = new JobPosting(pickFields(req.body));
    }

    posting.status = publishing ? "published" : "draft";

    // Check everything first so a failed publish doesn't use up a number
    await posting.validate();

    if (publishing) {
      const number = await Counter.next("job_posting");
      posting.postingNumber = number;
      posting.postingId = formatPostingId(number);
    }

    await posting.save();

    res.status(201).json({
      message: publishing ? "Posting published." : "Draft saved.",
      posting: {
        id: posting._id,
        postingId: posting.postingId || null,
        status: posting.status,
      },
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ message: first.message });
    }
    if (error.name === "CastError") {
      return res.status(400).json({ message: "Some of the information sent is not valid." });
    }
    console.error(error);
    res.status(500).json({ message: "Could not save the posting. Please try again." });
  }
});

// PUT /job-postings/<id>
// Edits a posting (draft or published). Only the recruiter who created it can edit it.
// Body: the posting fields, createdBy (the signed-in recruiter's ID), and
// action: "publish" to publish a draft. A published posting stays published
// and keeps its posting ID.
router.put("/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "That posting ID is not valid." });
    }

    const posting = await JobPosting.findById(req.params.id);
    if (!posting) {
      return res.status(404).json({ message: "That posting no longer exists." });
    }
    if (!isOwner(posting, req.body.createdBy)) {
      return res.status(403).json({ message: "You can only edit your own postings." });
    }

    // The owner never changes, so createdBy is not copied from the request
    const fields = pickFields(req.body);
    delete fields.createdBy;
    posting.set(fields);

    const publishing = posting.status === "draft" && req.body.action === "publish";
    if (publishing) {
      posting.status = "published";
    }

    // Check everything first so a failed publish doesn't use up a number
    await posting.validate();

    if (publishing) {
      const number = await Counter.next("job_posting");
      posting.postingNumber = number;
      posting.postingId = formatPostingId(number);
    }

    await posting.save();

    res.json({
      message: publishing ? "Posting published." : "Changes saved.",
      posting: {
        id: posting._id,
        postingId: posting.postingId || null,
        status: posting.status,
      },
    });
  } catch (error) {
    sendSaveError(res, error);
  }
});

// ===== ADDED FOR THE JOB SEEKER PAGE =====
// GET /job-postings?keyword=&location=&employmentType=&workplace=
// Lists published postings (drafts stay hidden), newest first.
router.get("/", async (req, res) => {
  try {
    const keyword = (req.query.keyword || "").trim();
    const location = (req.query.location || "").trim();
    const employmentType = (req.query.employmentType || "").trim();
    const workplace = (req.query.workplace || "").trim();
    const filter = { status: "published" };
 
    // Escape special characters so searches like "C++" don't break the regex
    const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
 
    if (keyword) {
      const regex = new RegExp(escape(keyword), "i");
      filter.$or = [{ title: regex }, { company: regex }, { description: regex }];
    }
    if (location) filter.location = new RegExp(escape(location), "i");
    if (employmentType) filter.employmentType = employmentType;
    if (workplace) filter.workplace = workplace;
 
    const postings = await JobPosting.find(filter)
      .select("-createdBy")
      .sort({ postingNumber: -1 });
 
    res.json({ postings });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not load postings. Please try again." });
  }
});
// ===== END OF ADDED PART =====


// GET /job-postings/recruiter/<userId>
// Lists every posting made by a recruiter. It includes drafts and published postings, sorted by last updated.
// The userId is the MongoDB ObjectId of the recruiter, not the postingId.
router.get("/recruiter/:userId", async (req, res) => {
  try {
    const userId = req.params.userId;

    const postings = await JobPosting.find({ createdBy: userId })
      .sort({ updatedAt: -1 });

    res.json({ postings });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({ message: "That user ID is not valid." });
    }
    console.error(error);
    res.status(500).json({ message: "Could not load your postings. Please try again." });
  }
});


// GET /job-postings/manage/<id>?userId=<recruiter id>
// Returns one posting with all its fields (draft or published), so the
// recruiter who created it can edit it. Other users get 403.
router.get("/manage/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "That posting ID is not valid." });
    }

    const posting = await JobPosting.findById(req.params.id);
    if (!posting) {
      return res.status(404).json({ message: "That posting no longer exists." });
    }
    if (!isOwner(posting, req.query.userId)) {
      return res.status(403).json({ message: "You can only edit your own postings." });
    }

    res.json({ posting });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not load the posting. Please try again." });
  }
});


// GET /job-postings/A-000000001
// Finds a published posting by its ID (for the search feature).
router.get("/:postingId", async (req, res) => {
  try {
    const postingId = req.params.postingId.trim().toUpperCase();
    const posting = await JobPosting.findOne({ postingId, status: "published" });

    if (!posting) {
      return res.status(404).json({ message: "No posting found with that ID." });
    }
    res.json({ posting });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not search right now. Please try again." });
  }
});

module.exports = router;