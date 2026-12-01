// Tests for the two AI features: the recruiter's resume review and the
// seeker's job matches (routes in ../ai_routes.js, Gemini helper in ../ai.js).
//
// Like the other tests, they don't need MongoDB or the Anthropic API: the
// database calls are replaced with stand-ins ("mocks"), and ai.complete (the
// one function that would call the model) is replaced with a canned reply. The
// real code under test is the route logic — ownership checks, assembling the
// data, shaping the response and handling failures — and the JSON parsing.
// Run them from the backend folder with:  node --test

const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const express = require("express");
const mongoose = require("mongoose");

const router = require("../ai_routes");
const ai = require("../ai");
const User = require("../models/User");
const JobPosting = require("../models/job_posting");
const Application = require("../models/Application");

const RECRUITER = new mongoose.Types.ObjectId().toString();
const OTHER = new mongoose.Types.ObjectId().toString();
const SEEKER = new mongoose.Types.ObjectId().toString();


// ---------- A small server with only the AI routes ----------

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/ai", router);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = "http://127.0.0.1:" + server.address().port + "/ai";
});

after(() => server.close());

async function send(method, url, body) {
  const response = await fetch(baseUrl + url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}


// ---------- Test data ----------

function makePosting(changes = {}) {
  const posting = new JobPosting({
    status: "published",
    postingNumber: 2,
    postingId: "A-000000002",
    title: "Junior Developer",
    company: "Acme",
    location: "Montreal, QC",
    workplace: "hybrid",
    employmentType: "full-time",
    description: "Build web features.",
    requirements: "JavaScript, HTML, CSS",
    contactEmail: "jobs@acme.com",
    createdBy: RECRUITER,
    ...changes,
  });
  return posting;
}

function makeApplication(posting, changes = {}) {
  return new Application({
    job: posting._id,
    applicant: {
      _id: new mongoose.Types.ObjectId(),
      first_name: "Sam",
      last_name: "Seeker",
      skills: ["JavaScript", "HTML"],
      experience: "Two internships building websites.",
      // no resume: the route falls back to the profile
    },
    applicationId: "APP-00001",
    answers: [{ question: "Eligible to work in Canada?", answer: "yes" }],
    status: "Applied",
    statusHistory: [{ status: "Applied" }],
    ...changes,
  });
}

// A canned model reply for the resume review
const REVIEW_JSON = {
  summary: "Sam is a junior developer with two internships.",
  strengths: ["JavaScript", "Eager to learn"],
  verdict: "Possible match",
  score: 72,
  reasons: ["Has JavaScript and HTML", "Limited professional experience"],
  met: ["JavaScript", "HTML"],
  missing: ["CSS depth"],
};

// A canned model reply for job matching (ids filled in per-test)
function matchesJson(ids) {
  return { matches: ids.map((id, i) => ({ id, score: 90 - i * 5, reason: "Fits your skills." })) };
}


// ---------- Mocks ----------

function mockReviewLookups(t, posting, application) {
  t.mock.method(JobPosting, "findById", async () => posting);
  t.mock.method(Application, "findById", () => ({ populate: async () => application }));
}

function mockComplete(t, value) {
  return t.mock.method(ai, "complete", async () => value);
}

function mockCompleteThrows(t, error) {
  return t.mock.method(ai, "complete", async () => { throw error; });
}


// ===================================================================
describe("ai.parseJson", () => {
  test("parses a plain JSON object", () => {
    assert.deepEqual(ai.parseJson('{"a":1}'), { a: 1 });
  });

  test("parses JSON wrapped in a ```json fence", () => {
    assert.deepEqual(ai.parseJson('```json\n{"a":1}\n```'), { a: 1 });
  });

  test("parses JSON with text around it", () => {
    assert.deepEqual(ai.parseJson('Here is the result: {"a":1} — done.'), { a: 1 });
  });

  test("throws a 500 AiError on unparseable text", () => {
    assert.throws(() => ai.parseJson("not json at all"), (e) => e instanceof ai.AiError && e.status === 500);
  });
});


// ===================================================================
describe("Feature A — resume review (recruiter)", () => {

  test("the owning recruiter gets a summary and a fit assessment", async (t) => {
    const posting = makePosting();
    const application = makeApplication(posting);
    mockReviewLookups(t, posting, application);
    const complete = mockComplete(t, REVIEW_JSON);

    const result = await send("POST", "/resume-review", {
      userId: RECRUITER, postingId: posting._id.toString(), applicationId: application._id.toString(),
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.review.verdict, "Possible match");
    assert.equal(result.body.review.score, 72);
    assert.deepEqual(result.body.review.met, ["JavaScript", "HTML"]);
    assert.equal(result.body.usedResume, false);          // no resume -> profile used
    assert.equal(complete.mock.callCount(), 1);
  });

  test("a recruiter cannot review applicants for someone else's posting", async (t) => {
    const posting = makePosting();
    const application = makeApplication(posting);
    mockReviewLookups(t, posting, application);
    const complete = mockComplete(t, REVIEW_JSON);

    const result = await send("POST", "/resume-review", {
      userId: OTHER, postingId: posting._id.toString(), applicationId: application._id.toString(),
    });

    assert.equal(result.status, 403);
    assert.equal(complete.mock.callCount(), 0);           // never calls the model
  });

  test("an application that belongs to another posting is rejected", async (t) => {
    const posting = makePosting();
    const otherPosting = makePosting({ _id: new mongoose.Types.ObjectId() });
    const application = makeApplication(otherPosting);     // job points elsewhere
    mockReviewLookups(t, posting, application);
    mockComplete(t, REVIEW_JSON);

    const result = await send("POST", "/resume-review", {
      userId: RECRUITER, postingId: posting._id.toString(), applicationId: application._id.toString(),
    });

    assert.equal(result.status, 404);
  });

  test("bad ids are rejected before any lookup", async (t) => {
    mockComplete(t, REVIEW_JSON);
    const result = await send("POST", "/resume-review", { userId: "x", postingId: "y", applicationId: "z" });
    assert.equal(result.status, 400);
  });

  test("a score out of range is clamped to 0-100", async (t) => {
    const posting = makePosting();
    const application = makeApplication(posting);
    mockReviewLookups(t, posting, application);
    mockComplete(t, { ...REVIEW_JSON, score: 140 });

    const result = await send("POST", "/resume-review", {
      userId: RECRUITER, postingId: posting._id.toString(), applicationId: application._id.toString(),
    });
    assert.equal(result.body.review.score, 100);
  });

  test("when AI is not configured, the route says so (503)", async (t) => {
    const posting = makePosting();
    const application = makeApplication(posting);
    mockReviewLookups(t, posting, application);
    mockCompleteThrows(t, new ai.AiError(503, "AI features are off: no ANTHROPIC_API_KEY is set on the server."));

    const result = await send("POST", "/resume-review", {
      userId: RECRUITER, postingId: posting._id.toString(), applicationId: application._id.toString(),
    });
    assert.equal(result.status, 503);
    assert.match(result.body.message, /ANTHROPIC_API_KEY/);
  });
});


// ===================================================================
describe("Feature B — job matches (seeker)", () => {

  function mockMatchLookups(t, user, postings, applied = []) {
    t.mock.method(User, "findById", () => ({ select: async () => user }));
    t.mock.method(Application, "find", () => ({ select: async () => applied }));
    t.mock.method(JobPosting, "find", () => ({ sort: () => ({ limit: async () => postings }) }));
  }

  function makeSeeker(changes = {}) {
    return new User({
      first_name: "Sam", last_name: "Seeker", email: "sam@test.ca", password: "password123",
      role: "seeker", skills: ["JavaScript", "React"], headline: "Front-end developer", ...changes,
    });
  }

  test("returns the postings the model picked, mapped back to real jobs", async (t) => {
    const seeker = makeSeeker();
    const p1 = makePosting({ _id: new mongoose.Types.ObjectId(), title: "React Developer" });
    const p2 = makePosting({ _id: new mongoose.Types.ObjectId(), title: "Data Analyst" });
    mockMatchLookups(t, seeker, [p1, p2]);
    mockComplete(t, matchesJson([p1._id.toString()]));

    const result = await send("GET", "/job-matches/" + SEEKER);
    assert.equal(result.status, 200);
    assert.equal(result.body.matches.length, 1);
    assert.equal(result.body.matches[0].posting.title, "React Developer");
    assert.equal(result.body.matches[0].score, 90);
    assert.equal(result.body.matches[0].posting.createdBy, undefined);  // owner id not leaked
  });

  test("ignores ids the model returns that aren't in the list", async (t) => {
    const seeker = makeSeeker();
    const p1 = makePosting({ _id: new mongoose.Types.ObjectId() });
    mockMatchLookups(t, seeker, [p1]);
    mockComplete(t, matchesJson([p1._id.toString(), new mongoose.Types.ObjectId().toString()]));

    const result = await send("GET", "/job-matches/" + SEEKER);
    assert.equal(result.body.matches.length, 1);          // the made-up id is dropped
  });

  test("an empty profile is asked to be filled in (422), without calling the model", async (t) => {
    const seeker = makeSeeker({ skills: [], headline: "", bio: "", experience: "", education: "" });
    const complete = mockComplete(t, matchesJson([]));
    t.mock.method(User, "findById", () => ({ select: async () => seeker }));

    const result = await send("GET", "/job-matches/" + SEEKER);
    assert.equal(result.status, 422);
    assert.equal(complete.mock.callCount(), 0);
  });

  test("no open postings returns an empty list with a note", async (t) => {
    const seeker = makeSeeker();
    mockMatchLookups(t, seeker, []);
    const complete = mockComplete(t, matchesJson([]));

    const result = await send("GET", "/job-matches/" + SEEKER);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.matches, []);
    assert.equal(complete.mock.callCount(), 0);           // nothing to rank
  });

  test("an invalid user id is rejected", async () => {
    const result = await send("GET", "/job-matches/not-an-id");
    assert.equal(result.status, 400);
  });
});
