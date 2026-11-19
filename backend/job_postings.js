const express = require("express");
const mongoose = require("mongoose");
const JobPosting = require("./models/job_posting");
const Counter = require("./models/Counter");
const Application = require("./models/Application");
const { onStatusChange } = require("./notification_triggers");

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
// Lists every posting made by a recruiter (drafts, published and archived), sorted by last updated.
// Each posting also gets applicationCounts, e.g. { total: 5, Applied: 2, Interview: 1, ... }.
// The userId is the MongoDB ObjectId of the recruiter, not the postingId.
router.get("/recruiter/:userId", async (req, res) => {
  try {
    const userId = req.params.userId;

    const postings = await JobPosting.find({ createdBy: userId })
      .sort({ updatedAt: -1 });

    // Count the applications of all these postings in one query, grouped by posting and status
    const groups = await Application.aggregate([
      { $match: { job: { $in: postings.map((posting) => posting._id) } } },
      { $group: { _id: { job: "$job", status: "$status" }, count: { $sum: 1 } } },
    ]);

    const counts = {};
    for (const group of groups) {
      const job = String(group._id.job);
      counts[job] = counts[job] || { total: 0 };
      counts[job][group._id.status] = group.count;
      counts[job].total += group.count;
    }

    res.json({
      postings: postings.map((posting) => ({
        ...posting.toObject(),
        applicationCounts: counts[String(posting._id)] || { total: 0 },
      })),
    });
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


// ===== RECRUITER DASHBOARD: applications and archiving =====

// Loads a posting and checks that the signed-in recruiter created it.
// Sends the error itself and returns null when something is wrong.
async function findOwnPosting(req, res, userId) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ message: "That posting ID is not valid." });
    return null;
  }
  const posting = await JobPosting.findById(req.params.id);
  if (!posting) {
    res.status(404).json({ message: "That posting no longer exists." });
    return null;
  }
  if (!isOwner(posting, userId)) {
    res.status(403).json({ message: "You can only manage your own postings." });
    return null;
  }
  return posting;
}

// The applicant details a recruiter needs to review an application
// (never the password or the resume file itself)
const APPLICANT_FIELDS =
  "first_name last_name email phone location headline bio skills education experience portfolio resume.file_name";

// GET /job-postings/<id>/applications?userId=<recruiter id>
// Lists the applications received for one posting, newest first, with each
// applicant's profile. Only the recruiter who created the posting can see them.
router.get("/:id/applications", async (req, res) => {
  try {
    const posting = await findOwnPosting(req, res, req.query.userId);
    if (!posting) return;

    const applications = await Application.find({ job: posting._id })
      .sort({ createdAt: -1 })
      .populate("applicant", APPLICANT_FIELDS);

    res.json({
      posting: {
        id: posting._id,
        postingId: posting.postingId || null,
        title: posting.title,
        company: posting.company,
        status: posting.status,
      },
      statuses: Application.STATUSES,
      applications: applications.map((application) => {
        const result = application.toObject();
        const applicant = result.applicant || {};
        // Say whether there is a resume to open, without sending the file
        result.applicant = { ...applicant, hasResume: Boolean(applicant.resume && applicant.resume.file_name) };
        delete result.applicant.resume;
        return result;
      }),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not load the applications. Please try again." });
  }
});

// PATCH /job-postings/<id>/applications/<applicationId>
// Changes an application's status (Applied, Under Review, Interview, Offered, Rejected).
// Body: { userId, status, note }. The note is optional and is shown to the applicant
// in their status history (e.g. "Interview on Monday at 10am").
// Only the recruiter who created the posting can do this.
router.patch("/:id/applications/:applicationId", async (req, res) => {
  try {
    const { userId, status } = req.body || {};
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";

    if (!Application.STATUSES.includes(status)) {
      return res.status(400).json({
        message: "Status must be one of: " + Application.STATUSES.join(", ") + ".",
      });
    }

    const posting = await findOwnPosting(req, res, userId);
    if (!posting) return;

    const application = mongoose.isValidObjectId(req.params.applicationId)
      ? await Application.findById(req.params.applicationId)
      : null;

    // The application must belong to this posting
    if (!application || String(application.job) !== String(posting._id)) {
      return res.status(404).json({ message: "Application not found." });
    }

    if (application.status === status && !note) {
      return res.json({ message: "The status is already " + status + ".", application });
    }

    const previousStatus = application.status;
    application.setStatus(status, note || undefined);
    await application.save();

    res.json({ message: "Status changed to " + status + ".", application });

    // Tell the candidate (an "Interview" status sends an interview invitation).
    // Sent after answering, so a slow notification never delays the recruiter's page.
    onStatusChange(application, previousStatus, note);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not update the status. Please try again." });
  }
});

// PATCH /job-postings/<id>/archive
// Body: { userId, archived: true } archives a published posting: job seekers no longer
// see it and can't apply, but its applications are kept.
// Body: { userId, archived: false } restores it (published again, same posting ID).
router.patch("/:id/archive", async (req, res) => {
  try {
    const { userId, archived } = req.body || {};
    if (typeof archived !== "boolean") {
      return res.status(400).json({ message: "Say whether to archive (true) or restore (false)." });
    }

    const posting = await findOwnPosting(req, res, userId);
    if (!posting) return;

    if (archived && posting.status !== "published") {
      return res.status(409).json({ message: "Only published postings can be archived." });
    }
    if (!archived && posting.status !== "archived") {
      return res.status(409).json({ message: "Only archived postings can be restored." });
    }

    posting.status = archived ? "archived" : "published";
    await posting.save();

    res.json({
      message: archived ? "Posting archived." : "Posting restored.",
      posting: { id: posting._id, postingId: posting.postingId, status: posting.status },
    });
  } catch (error) {
    sendSaveError(res, error);
  }
});

// ===== END OF RECRUITER DASHBOARD =====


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