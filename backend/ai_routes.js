// ===== AI feature routes =====
// Two Generative-AI features, both powered by Gemini (Google) through ./ai.js:
//
//   POST /ai/resume-review          (recruiter) summarise a candidate and judge fit
//   GET  /ai/job-matches/:userId    (seeker)    recommend the best-fitting postings
//
// Full write-up (purpose, inputs, prompt, validation, limits, privacy,
// failure handling) is in docs/ai-features.md.

const express = require("express");
const mongoose = require("mongoose");

const ai = require("./ai");
const User = require("./models/User");
const JobPosting = require("./models/job_posting");
const Application = require("./models/Application");

const router = express.Router();

// Turns an AiError (or any error) into a clean JSON response for the browser.
function sendAiError(res, error) {
  if (error instanceof ai.AiError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error(error);
  return res.status(500).json({ message: "The AI request failed. Please try again." });
}

// Keeps long text from blowing up the prompt (and the cost). Trims to a word.
function clip(text, max) {
  const value = (text || "").toString().trim();
  if (value.length <= max) return value;
  return value.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

// A plain-text version of a seeker's typed profile, used as the resume
// fallback and as the seeker's description for matching.
function profileText(user) {
  const lines = [];
  if (user.headline) lines.push("Headline: " + user.headline);
  if (user.skills && user.skills.length) lines.push("Skills: " + user.skills.join(", "));
  if (user.experience) lines.push("Experience: " + user.experience);
  if (user.education) lines.push("Education: " + user.education);
  if (user.bio) lines.push("About: " + user.bio);
  if (user.pref_work_arrangement) lines.push("Preferred workplace: " + user.pref_work_arrangement);
  if (user.employment_type) lines.push("Preferred job type: " + user.employment_type);
  if (user.location) lines.push("Location: " + user.location);
  return lines.join("\n");
}


// ===================================================================
// Feature A — Recruiter: résumé summary + fit assessment
// POST /ai/resume-review
// Body: { userId (recruiter), postingId, applicationId }
// ===================================================================
router.post("/resume-review", async (req, res) => {
  try {
    const { userId, postingId, applicationId } = req.body || {};

    if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(postingId) || !mongoose.isValidObjectId(applicationId)) {
      return res.status(400).json({ message: "Missing or invalid ids." });
    }

    // The posting must exist and belong to the recruiter asking.
    const posting = await JobPosting.findById(postingId);
    if (!posting) return res.status(404).json({ message: "That posting no longer exists." });
    if (String(posting.createdBy) !== String(userId)) {
      return res.status(403).json({ message: "You can only review applicants for your own postings." });
    }

    // The application must belong to that posting; load the applicant + resume.
    const application = await Application.findById(applicationId).populate(
      "applicant",
      "first_name last_name headline skills experience education bio portfolio resume"
    );
    if (!application || String(application.job) !== String(postingId)) {
      return res.status(404).json({ message: "That application was not found for this posting." });
    }

    const applicant = application.applicant || {};

    // Build the candidate content: the resume (PDF/Word) plus the typed profile,
    // and the screening answers. If the resume can't be read, the profile carries it.
    const resumeContent = await ai.resumeToContent(applicant.resume);
    const profile = profileText(applicant);
    const answers = (application.answers || [])
      .map((a) => "Q: " + a.question + "\nA: " + (a.answer || "(no answer)"))
      .join("\n");

    const candidateParts = [];
    if (resumeContent && resumeContent.block) candidateParts.push(resumeContent.block);
    const typed =
      "Candidate profile on Career Connect:\n" + (profile || "(the candidate left their profile blank)") +
      (answers ? "\n\nScreening answers for this job:\n" + answers : "");
    candidateParts.push({ type: "text", text: typed });

    const usedResume = Boolean(resumeContent && resumeContent.block);

    const jobText =
      "Job title: " + posting.title +
      "\nCompany: " + (posting.company || "") +
      "\nLocation: " + (posting.location || "") +
      "\nWorkplace: " + (posting.workplace || "") +
      "\nType: " + (posting.employmentType || "") +
      "\n\nDescription:\n" + clip(posting.description, 2500) +
      "\n\nRequirements:\n" + clip(posting.requirements, 2500);

    const system =
      "You are a hiring assistant helping a recruiter review one job application. " +
      "Base everything ONLY on the candidate material and the job provided; never invent " +
      "experience, employers, schools or skills that are not stated. If the material is thin, " +
      "say so rather than guessing. Be concise, specific and neutral. " +
      "You are a decision-support tool, not the decision-maker. " +
      'Reply with ONLY a JSON object of this exact shape: ' +
      '{"summary": string (3-4 sentences about the candidate), ' +
      '"strengths": string[] (2-5 short points), ' +
      '"verdict": "Strong match" | "Possible match" | "Weak match", ' +
      '"score": integer 0-100, ' +
      '"reasons": string[] (2-4 short points explaining the verdict against the requirements), ' +
      '"met": string[] (requirements the candidate clearly meets), ' +
      '"missing": string[] (requirements not shown in the material)}.';

    const content = [
      { type: "text", text: "=== JOB ===\n" + jobText },
      { type: "text", text: "=== CANDIDATE ===" },
      ...candidateParts,
      { type: "text", text: "Assess how well this candidate fits this specific job. Return only the JSON object." },
    ];

    const result = await ai.complete({ system, content, maxTokens: 2048 });

    // Keep only the fields we promised the frontend, with safe defaults.
    res.json({
      review: {
        summary: typeof result.summary === "string" ? result.summary : "",
        strengths: Array.isArray(result.strengths) ? result.strengths : [],
        verdict: ["Strong match", "Possible match", "Weak match"].includes(result.verdict) ? result.verdict : "Possible match",
        score: Number.isFinite(result.score) ? Math.max(0, Math.min(100, Math.round(result.score))) : null,
        reasons: Array.isArray(result.reasons) ? result.reasons : [],
        met: Array.isArray(result.met) ? result.met : [],
        missing: Array.isArray(result.missing) ? result.missing : [],
      },
      usedResume,
      note: resumeContent ? resumeContent.note : "No resume was uploaded, so the candidate's profile was used.",
    });
  } catch (error) {
    sendAiError(res, error);
  }
});


// ===================================================================
// Feature B — Seeker: recommended job postings
// GET /ai/job-matches/:userId   (optional ?limit=5)
// ===================================================================
router.get("/job-matches/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: "That user id is not valid." });
    }

    const user = await User.findById(userId).select(
      "role headline skills experience education bio pref_work_arrangement employment_type location resume"
    );
    if (!user) return res.status(404).json({ message: "We couldn't find your account." });

    const profile = profileText(user);

    // Also read the uploaded résumé (PDF natively, Word as text), the same way
    // the recruiter review does. Matching can run on the résumé, the typed
    // profile, or both — but it needs at least one of them.
    const resumeContent = await ai.resumeToContent(user.resume);
    const usedResume = Boolean(resumeContent && resumeContent.block);

    if (!profile && !usedResume) {
      return res.status(422).json({
        message: "Add some skills or a headline to your profile, or upload a résumé, so we can match you to jobs.",
      });
    }

    // Open postings the seeker could still apply to (exclude ones already applied to).
    const applied = await Application.find({ applicant: userId }).select("job");
    const appliedIds = new Set(applied.map((a) => String(a.job)));

    const postings = (await JobPosting.find({ status: "published" }).sort({ postingNumber: -1 }).limit(60))
      .filter((p) => !appliedIds.has(String(p._id)));

    if (postings.length === 0) {
      return res.json({ matches: [], note: "There are no open postings to match right now." });
    }

    const limit = Math.max(1, Math.min(10, parseInt(req.query.limit, 10) || 5));

    // Give Gemini a compact list; it ranks by id so we can map back to full jobs.
    const jobList = postings
      .map((p, i) =>
        "#" + i + " id=" + p._id +
        " | " + p.title + " at " + (p.company || "?") +
        " | " + (p.location || "?") + " | " + (p.workplace || "?") + " | " + (p.employmentType || "?") +
        "\n   " + clip(p.description, 300))
      .join("\n");

    const system =
      "You are a job-matching assistant for one job seeker. Using the seeker's résumé " +
      "and/or typed profile, choose the postings that best fit their skills, experience and " +
      "preferences, best first. Use ONLY the postings given; never invent a job or an id. Only " +
      "include genuinely relevant postings — it is fine to return fewer than asked, or none. Keep " +
      "each reason to one short, specific sentence addressed to the seeker (\"you\"). " +
      'Reply with ONLY a JSON object: {"matches": [{"id": string (the id= value, copied exactly), ' +
      '"score": integer 0-100, "reason": string}]} with at most ' + limit + " items.";

    // Content as blocks: the typed profile, the résumé (text or PDF), then the postings.
    const content = [
      { type: "text", text: "=== SEEKER PROFILE ===\n" + (profile || "(no typed profile)") },
    ];
    if (resumeContent && resumeContent.block) {
      content.push({ type: "text", text: "=== SEEKER RÉSUMÉ ===" });
      content.push(resumeContent.block);
    }
    content.push({
      type: "text",
      text: "=== OPEN JOB POSTINGS ===\n" + jobList +
        "\n\nReturn only the JSON object with your best matches (at most " + limit + ").",
    });

    const result = await ai.complete({ system, content, maxTokens: 2048 });

    // Map the model's ids back to real postings (ignore anything that doesn't match).
    const byId = new Map(postings.map((p) => [String(p._id), p]));
    const seen = new Set();
    const matches = [];
    for (const m of Array.isArray(result.matches) ? result.matches : []) {
      const id = String(m && m.id || "").trim();
      const posting = byId.get(id);
      if (!posting || seen.has(id)) continue;
      seen.add(id);
      matches.push({
        posting: { ...posting.toObject(), createdBy: undefined },
        score: Number.isFinite(m.score) ? Math.max(0, Math.min(100, Math.round(m.score))) : null,
        reason: typeof m.reason === "string" ? m.reason : "",
      });
      if (matches.length >= limit) break;
    }

    res.json({
      matches,
      usedResume,
      note: matches.length ? null : "No open postings closely match your profile yet. Try adding more skills.",
    });
  } catch (error) {
    sendAiError(res, error);
  }
});

module.exports = router;