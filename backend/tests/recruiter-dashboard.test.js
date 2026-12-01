// Tests for Feature 1: Recruiter Dashboard and Posting Management.
// Recruiters edit and archive their postings, see the applications each posting
// received, filter them, review candidates and update their status.
//
// Run by the CI pipeline (GitHub Actions). Like the other tests, they don't need
// MongoDB: the database calls (findById, find, save...) are replaced with stand-ins
// ("mocks"), while the route code and the posting rules are the real code.
// Run them yourself from the backend folder with:  node --test
//
// Every test follows the same 3 steps:
//   1. Arrange: make the data (a posting, some applications) the routes will "find"
//   2. Act:     send a request to the route, like the browser would
//   3. Assert:  check the answer and what was (or wasn't) saved

const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const mongoose = require("mongoose");

const router = require("../job_postings");
const JobPosting = require("../models/job_posting");
const Application = require("../models/Application");
const Counter = require("../models/Counter");

// Two made-up users: the recruiter who owns the postings, and another recruiter
const OWNER = new mongoose.Types.ObjectId().toString();
const OTHER_RECRUITER = new mongoose.Types.ObjectId().toString();


// ---------- A small server with only the job postings routes ----------

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  // Stand-in for the sign-in session: in the real server, express-session fills
  // req.session from the cookie. Here the test says who is signed in with
  // headers (no headers = nobody is signed in).
  app.use((req, res, next) => {
    const userId = req.get("x-test-user");
    req.session = userId ? { userId, role: req.get("x-test-role") || "recruiter" } : {};
    next();
  });
  app.use("/job-postings", router);
  server = app.listen(0);                       // 0 = any free port
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = "http://127.0.0.1:" + server.address().port + "/job-postings";
});

after(() => server.close());

// Who sends the request: the user named in it (userId or createdBy in the body,
// or ?userId= in the URL, like the pages used to send), otherwise the OWNER.
// The server itself ignores those fields and only trusts the session.
function senderOf(url, body) {
  const fromUrl = new URL(url, "http://x").searchParams.get("userId");
  return (body && (body.userId || body.createdBy)) || fromUrl || OWNER;
}

// Sends a request to the test server, signed in (see senderOf), and returns { status, body }.
// options.as = a user ID to sign in as, null = not signed in; options.role = "seeker" or "recruiter"
async function send(method, url, body, options = {}) {
  const as = options.as === undefined ? senderOf(url, body) : options.as;
  const headers = { "Content-Type": "application/json" };
  if (as) {
    headers["x-test-user"] = as;
    headers["x-test-role"] = options.role || "recruiter";
  }
  const response = await fetch(baseUrl + url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}


// ---------- Test data ----------

// A published posting owned by OWNER (change any field with `changes`)
function makePosting(changes = {}) {
  return new JobPosting({
    status: "published",
    postingNumber: 2,
    postingId: "A-000000002",
    title: "Junior Developer",
    company: "Acme",
    location: "Montreal, QC",
    category: "Software & IT",
    description: "Build things.",
    requirements: "JavaScript",
    contactEmail: "jobs@acme.com",
    createdBy: OWNER,
    ...changes,
  });
}

// An application to `posting`
function makeApplication(posting, changes = {}) {
  return new Application({
    job: posting._id,
    applicant: new mongoose.Types.ObjectId(),
    applicationId: "APP-00001",
    status: "Applied",
    statusHistory: [{ status: "Applied" }],
    ...changes,
  });
}

// The fields the create/edit form sends
function formFields(posting, changes = {}) {
  return {
    title: posting.title,
    company: posting.company,
    category: posting.category,
    location: posting.location,
    description: posting.description,
    requirements: posting.requirements,
    contactEmail: posting.contactEmail,
    ...changes,
  };
}


// ---------- Mocks: stand-ins for the database ----------
// t.mock puts the real functions back automatically after each test.

// The routes will "find" this posting, and saving it is recorded instead of written
function mockPosting(t, posting) {
  t.mock.method(JobPosting, "findById", async () => posting);
  return t.mock.method(posting, "save", async function () { return this; });
}

// Same for an application
function mockApplication(t, application) {
  t.mock.method(Application, "findById", async () => application);
  return t.mock.method(application, "save", async function () { return this; });
}

// Application.find(...).sort(...).populate(...) returns these applications
function mockApplicationList(t, applications) {
  const find = t.mock.method(Application, "find", () => ({
    sort: () => ({ populate: async () => applications }),
  }));
  return find;
}

function listRoutes() {
  return router.stack
    .filter((layer) => layer.route)
    .map((layer) => Object.keys(layer.route.methods)[0].toUpperCase() + " " + layer.route.path);
}


// ===================================================================
describe("Edit job postings", () => {

  test("the recruiter who created a posting can load it to edit", async (t) => {
    mockPosting(t, makePosting());

    const result = await send("GET", "/manage/" + new mongoose.Types.ObjectId() + "?userId=" + OWNER);

    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body.posting.title, "Junior Developer");
  });

  test("another recruiter cannot load or save someone else's posting", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);

    const load = await send("GET", "/manage/" + posting._id + "?userId=" + OTHER_RECRUITER);
    const edit = await send("PUT", "/" + posting._id, {
      ...formFields(posting, { title: "Changed by someone else" }),
      createdBy: OTHER_RECRUITER,
    });

    assert.strictEqual(load.status, 403);
    assert.strictEqual(edit.status, 403);
    assert.strictEqual(save.mock.callCount(), 0, "nothing should be saved");
    assert.strictEqual(posting.title, "Junior Developer");
  });

  test("editing a published posting saves the changes and keeps its posting ID", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);

    const result = await send("PUT", "/" + posting._id, {
      ...formFields(posting, { title: "Senior Developer" }),
      createdBy: OWNER,
    });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(save.mock.callCount(), 1);
    assert.strictEqual(posting.title, "Senior Developer");
    assert.strictEqual(result.body.posting.postingId, "A-000000002");
  });

  test("an edit that removes a required field is rejected", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);

    const result = await send("PUT", "/" + posting._id, {
      ...formFields(posting, { title: "" }),
      createdBy: OWNER,
    });

    assert.strictEqual(result.status, 400);
    assert.strictEqual(result.body.message, "Job title is required.");
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("a draft can be finished and published, which gives it a posting ID", async (t) => {
    const posting = makePosting({ status: "draft", postingId: undefined, postingNumber: undefined });
    mockPosting(t, posting);
    t.mock.method(Counter, "next", async () => 7);

    const result = await send("PUT", "/" + posting._id, {
      ...formFields(posting),
      createdBy: OWNER,
      action: "publish",
    });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(posting.status, "published");
    assert.strictEqual(result.body.posting.postingId, "A-000000007");
  });
});


// ===================================================================
describe("See the applications received for each posting", () => {

  test("My postings shows how many applications each posting has, by status", async (t) => {
    const posting = makePosting();
    t.mock.method(JobPosting, "find", () => ({ sort: async () => [posting] }));
    // What MongoDB's aggregate returns: one count per posting and status
    t.mock.method(Application, "aggregate", async () => [
      { _id: { job: posting._id, status: "Applied" }, count: 2 },
      { _id: { job: posting._id, status: "Interview" }, count: 1 },
    ]);

    const result = await send("GET", "/recruiter/" + OWNER);

    assert.strictEqual(result.status, 200);
    assert.deepStrictEqual(result.body.postings[0].applicationCounts, { total: 3, Applied: 2, Interview: 1 });
  });

  test("a posting with no applications shows 0", async (t) => {
    t.mock.method(JobPosting, "find", () => ({ sort: async () => [makePosting()] }));
    t.mock.method(Application, "aggregate", async () => []);

    const result = await send("GET", "/recruiter/" + OWNER);

    assert.deepStrictEqual(result.body.postings[0].applicationCounts, { total: 0 });
  });

  test("the recruiter sees the applicants of their posting, newest first, with their profile", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting, { coverLetter: "Hello!" });
    const find = mockApplicationList(t, [application]);
    // What populate() fills in: the applicant's profile (with a resume uploaded)
    t.mock.method(application, "toObject", () => ({
      _id: application._id,
      status: "Applied",
      coverLetter: "Hello!",
      applicant: { first_name: "Maya", last_name: "Chen", email: "maya@example.com", resume: { file_name: "maya.pdf" } },
    }));

    const result = await send("GET", "/" + posting._id + "/applications?userId=" + OWNER);

    assert.strictEqual(result.status, 200);
    assert.deepStrictEqual(find.mock.calls[0].arguments[0], { job: posting._id }, "only this posting's applications");
    assert.deepStrictEqual(result.body.statuses, ["Applied", "Under Review", "Interview", "Offered", "Rejected"]);
    const sent = result.body.applications[0];
    assert.strictEqual(sent.applicant.first_name, "Maya");
    assert.strictEqual(sent.coverLetter, "Hello!");
    assert.strictEqual(sent.applicant.hasResume, true);
    assert.strictEqual(sent.applicant.resume, undefined, "the resume file is never sent");
  });

  test("the applicant's password and resume file are never requested", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const populate = t.mock.fn(async () => []);
    t.mock.method(Application, "find", () => ({ sort: () => ({ populate }) }));

    await send("GET", "/" + posting._id + "/applications?userId=" + OWNER);

    const fields = populate.mock.calls[0].arguments[1];
    assert.ok(!fields.includes("password"), "the password must not be loaded");
    assert.ok(!fields.includes("resume.data"), "the resume file must not be loaded");
  });

  test("another recruiter cannot see the applicants of someone else's posting", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const find = mockApplicationList(t, [makeApplication(posting)]);

    const result = await send("GET", "/" + posting._id + "/applications?userId=" + OTHER_RECRUITER);

    assert.strictEqual(result.status, 403);
    assert.strictEqual(result.body.applications, undefined);
    assert.strictEqual(find.mock.callCount(), 0, "applications should not even be searched");
  });
});


// ===================================================================
describe("Review candidates and update their status", () => {

  test("the recruiter can change an application's status, with a note for the applicant", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await send("PATCH", "/" + posting._id + "/applications/" + application._id, {
      userId: OWNER,
      status: "Interview",
      note: "Interview on Monday at 10am",
    });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(save.mock.callCount(), 1);
    assert.strictEqual(application.status, "Interview");
    // The change is added to the history the applicant sees
    const latest = application.statusHistory[application.statusHistory.length - 1];
    assert.strictEqual(latest.status, "Interview");
    assert.strictEqual(latest.note, "Interview on Monday at 10am");
  });

  test("only the five statuses are accepted", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await send("PATCH", "/" + posting._id + "/applications/" + application._id, {
      userId: OWNER,
      status: "Hired!!",
    });

    assert.strictEqual(result.status, 400);
    assert.strictEqual(save.mock.callCount(), 0);
    assert.strictEqual(application.status, "Applied");
  });

  test("another recruiter cannot change the status", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await send("PATCH", "/" + posting._id + "/applications/" + application._id, {
      userId: OTHER_RECRUITER,
      status: "Rejected",
    });

    assert.strictEqual(result.status, 403);
    assert.strictEqual(save.mock.callCount(), 0);
    assert.strictEqual(application.status, "Applied");
  });

  test("an application to a different posting can't be changed through this posting", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    // Applied to another posting, which this recruiter may not own
    const application = makeApplication(makePosting());
    const save = mockApplication(t, application);

    const result = await send("PATCH", "/" + posting._id + "/applications/" + application._id, {
      userId: OWNER,
      status: "Offered",
    });

    assert.strictEqual(result.status, 404);
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("saving the same status without a note changes nothing", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await send("PATCH", "/" + posting._id + "/applications/" + application._id, {
      userId: OWNER,
      status: "Applied",
    });

    assert.strictEqual(result.status, 200);
    assert.strictEqual(save.mock.callCount(), 0);
    assert.strictEqual(application.statusHistory.length, 1, "no extra history entry");
  });
});


// ===================================================================
describe("Archive postings", () => {

  test("a published posting can be archived, and keeps its posting ID", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);

    const result = await send("PATCH", "/" + posting._id + "/archive", { userId: OWNER, archived: true });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(save.mock.callCount(), 1);
    assert.strictEqual(posting.status, "archived");
    assert.strictEqual(result.body.posting.postingId, "A-000000002");
  });

  test("an archived posting can be restored", async (t) => {
    const posting = makePosting({ status: "archived" });
    mockPosting(t, posting);

    const result = await send("PATCH", "/" + posting._id + "/archive", { userId: OWNER, archived: false });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(posting.status, "published");
  });

  test("drafts cannot be archived", async (t) => {
    const posting = makePosting({ status: "draft" });
    const save = mockPosting(t, posting);

    const result = await send("PATCH", "/" + posting._id + "/archive", { userId: OWNER, archived: true });

    assert.strictEqual(result.status, 409);
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("another recruiter cannot archive someone else's posting", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);

    const result = await send("PATCH", "/" + posting._id + "/archive", { userId: OTHER_RECRUITER, archived: true });

    assert.strictEqual(result.status, 403);
    assert.strictEqual(save.mock.callCount(), 0);
    assert.strictEqual(posting.status, "published");
  });

  test("job seekers only get published postings, so archived ones are hidden", async (t) => {
    // Record the filter the job seeker list asks MongoDB for
    let filter = null;
    const chain = { select: () => chain, sort: async () => [] };
    t.mock.method(JobPosting, "find", (f) => { filter = f; return chain; });
    let searched = null;
    t.mock.method(JobPosting, "findOne", async (f) => { searched = f; return null; });

    await send("GET", "/");
    const open = await send("GET", "/A-000000002");

    assert.strictEqual(filter.status, "published");
    assert.strictEqual(searched.status, "published");
    assert.strictEqual(open.status, 404);
  });

  test("archived postings still need every required field", () => {
    const posting = makePosting({ status: "archived", title: "" });

    const error = posting.validateSync();

    assert.ok(error && error.errors.title, "an archived posting without a title should be invalid");
    assert.strictEqual(makePosting({ status: "archived" }).validateSync(), undefined);
  });
});


// ===================================================================
describe("The recruiter pages", () => {

  const PAGES = path.join(__dirname, "..", "..", "frontend", "pages");
  const read = (...parts) => fs.readFileSync(path.join(PAGES, ...parts), "utf8");

  test("the routes exist, before the posting ID search route", () => {
    const routes = listRoutes();
    for (const route of ["GET /manage/:id", "PUT /:id", "GET /:id/applications",
      "PATCH /:id/applications/:applicationId", "PATCH /:id/archive"]) {
      assert.ok(routes.includes(route), route + " is missing");
    }
    assert.ok(routes.indexOf("GET /:id/applications") < routes.indexOf("GET /:postingId"));
  });

  test("My postings links to each posting's applicants and can archive or restore it", () => {
    const html = read("recruiter", "my-postings.html");
    assert.ok(html.includes('"applicants.html?posting=" + encodeURIComponent(posting._id)'), "no View applicants link");
    assert.ok(html.includes('"create-job-posting.html?id=" + encodeURIComponent(posting._id)'), "no Edit link");
    assert.ok(html.includes('"/archive"'), "does not call the archive route");
    assert.ok(html.includes('data-filter="archived"'), "no Archived filter");
    assert.ok(html.includes("applicationCounts"), "does not show the application counts");
  });

  test("the applicants page loads the applications and saves status changes", () => {
    const html = read("recruiter", "applicants.html");
    assert.ok(html.includes('"/applications?userId="'), "does not load GET /:id/applications");
    assert.ok(html.includes('method: "PATCH"'), "does not save status changes");
    assert.ok(html.includes('id="date-filter"') && html.includes('id="sort-order"'), "missing the date filter or sort");
    assert.ok(html.includes('id="status-filters"'), "missing the status filter");
  });

  test("applicant text is shown safely (never inserted as HTML)", () => {
    for (const file of ["applicants.html", "my-postings.html"]) {
      assert.ok(!read("recruiter", file).includes("innerHTML"), file + " uses innerHTML");
    }
  });
});

describe("Recruiter pages look like the job seeker pages", () => {
  const PAGES = ["my-postings.html", "applicants.html", "create-job-posting.html"];
  const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "pages", ...parts), "utf8");
  const layoutScript = () => fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "js", "recruiter-layout.js"), "utf8");

  test("every recruiter page uses the seeker layout: header, profile card and side tabs", () => {
    for (const file of PAGES) {
      const html = read("recruiter", file);
      assert.ok(html.includes('href="../../css/seeker.css"'), file + " should load seeker.css");
      assert.ok(html.includes('<body class="seeker-page recruiter-page">'), file + " should use the seeker page style");
      assert.ok(html.includes('<header class="cc-header">') && html.includes('class="cc-wrap cc-layout"'), file + " is missing the shared header or layout");
      assert.ok(html.includes('<script src="../../js/recruiter-layout.js"></script>'), file + " should fill in the recruiter's name");
    }
  });

  test("the header has My profile and Log out, and the tabs lead to every recruiter section", () => {
    for (const file of PAGES) {
      const html = read("recruiter", file);
      assert.ok(html.includes('class="cc-header-profile" href="../auth/profile-management.html"'), file + " has no profile link");
      // Each page's own script signs out from the link with id="sign-out"
      assert.ok(html.includes('class="cc-logout" href="../auth/login.html" id="sign-out">Log out</a>'), file + " has no Log out");
      for (const tab of ["my-postings.html", "create-job-posting.html"]) {
        assert.ok(html.includes('<a class="cc-tab" href="' + tab + '"'), file + " is missing the tab to " + tab);
      }
      // Recruiters stay on their side: no tab to the job seekers' job list
      assert.ok(!html.includes('class="cc-tab" href="../seeker/'), file + " links a tab to the seeker pages");
    }
  });

  test("the current section is highlighted (editing a posting counts as My postings)", () => {
    assert.ok(read("recruiter", "my-postings.html").includes('href="my-postings.html" aria-current="page"'));
    assert.ok(read("recruiter", "applicants.html").includes('href="my-postings.html" aria-current="page"'));
    assert.ok(read("recruiter", "create-job-posting.html").includes('href="create-job-posting.html" aria-current="page"'));
    assert.ok(layoutScript().includes('postingsTab.setAttribute("aria-current", "page")'));
  });

  test("on the profile page, recruiters are sent back to My postings, not the job seekers' job list", () => {
    const profile = read("auth", "profile-management.html");
    const recruiterPart = profile.slice(profile.indexOf("// ---------- RECRUITER VERSION ----------"));
    assert.ok(recruiterPart.includes('document.querySelector(".cc-logo").href = MY_POSTINGS;'));
    assert.ok(recruiterPart.includes("backLink.href = MY_POSTINGS;"));
    assert.ok(recruiterPart.includes('.summary-links a[href="/frontend/pages/seeker/seekerhomepage.html"]\').remove()'));
    // Post a job is one click away, like on the recruiter pages
    assert.ok(recruiterPart.includes('postLink.href = "/frontend/pages/recruiter/create-job-posting.html";'));
    // Job preferences and Resume are only for job seekers
    assert.ok(recruiterPart.includes('document.querySelector("#pref-work-arrangement").closest("section").hidden = true;'));
    assert.ok(recruiterPart.includes('document.querySelector("#resume").closest("section").hidden = true;'));
  });

  test("every recruiter page reads the signed-in user in the same order as the profile and seeker pages", () => {
    const SAME_ORDER = 'JSON.parse(localStorage.getItem("user") || sessionStorage.getItem("currentUser"))';
    for (const file of PAGES) assert.ok(read("recruiter", file).includes(SAME_ORDER), file + " reads the user in a different order");
    assert.ok(layoutScript().includes(SAME_ORDER));
  });

  test("recruiters who land on the job seeker pages (like after logging in) are sent to My postings", () => {
    const seeker = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "js", "seeker.js"), "utf8");
    assert.ok(seeker.includes("/\\/(seekerhomepage|applications|activity)\\.html$/.test(window.location.pathname)"));
    assert.ok(seeker.includes('const MY_POSTINGS_PAGE = "/frontend/pages/recruiter/my-postings.html";'));
  });

  test("the posting ID is shown as text, not as an empty field", () => {
    const html = read("recruiter", "create-job-posting.html");
    assert.ok(!html.includes('<input type="text" id="posting_id"'), "the posting ID shouldn't be an input");
    assert.ok(html.includes('id="posting_id"') && html.includes("Assigned when you publish"));
    assert.ok(html.includes("showPostingId(posting.postingId)"), "editing should show the posting's real ID");
  });
});


describe("Static analysis of the recruiter code", () => {
  const ROOT = path.join(__dirname, "..", "..");
  const RECRUITER_FILES = ["frontend/pages/recruiter/*.html", "frontend/js/recruiter-layout.js",
    "backend/job_postings.js", "backend/tests/recruiter-dashboard.test.js"];

  test("npm run lint (run by CI) checks every recruiter file, and lint:recruiter checks them alone", () => {
    const scripts = JSON.parse(fs.readFileSync(path.join(ROOT, "backend", "package.json"), "utf8")).scripts;
    for (const file of RECRUITER_FILES) {
      assert.ok(scripts.lint.includes(file), "npm run lint is missing " + file);
      assert.ok(scripts["lint:recruiter"].includes(file), "npm run lint:recruiter is missing " + file);
    }
  });

  test("the before and after reports are kept, and the after report has no problems", () => {
    const folder = path.join(ROOT, "docs", "static-analysis");
    assert.ok(fs.existsSync(path.join(folder, "eslint-recruiter-before.txt")));
    assert.ok(fs.readFileSync(path.join(folder, "eslint-recruiter-after.txt"), "utf8").includes("No problems found (0 errors, 0 warnings)."));
  });
});


// ===================================================================
describe("Interview details", () => {
  const changeStatus = (posting, application, body) =>
    send("PATCH", "/" + posting._id + "/applications/" + application._id, { userId: OWNER, ...body });

  test("moving an application to Interview can save the date, format, location and contact", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await changeStatus(posting, application, {
      status: "Interview",
      note: "Bring your portfolio",
      interview: { date: "2026-12-03T15:00:00.000Z", format: "Video call", location: "  https://meet.example.com/abc  ", contact: "Sam Lee, sam@acme.com" },
    });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(save.mock.callCount(), 1);
    assert.strictEqual(application.status, "Interview");
    assert.strictEqual(application.interview.date.toISOString(), "2026-12-03T15:00:00.000Z");
    assert.strictEqual(application.interview.format, "Video call");
    assert.strictEqual(application.interview.location, "https://meet.example.com/abc", "spaces are trimmed");
    assert.strictEqual(application.interview.contact, "Sam Lee, sam@acme.com");
    // The applicant gets the details back with the application (My applications > Interviews)
    assert.strictEqual(result.body.application.interview.format, "Video call");
  });

  test("every detail is optional", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    mockApplication(t, application);

    const result = await changeStatus(posting, application, { status: "Interview", interview: { date: "", format: "Phone call", location: "", contact: "" } });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(application.interview.format, "Phone call");
    assert.strictEqual(application.interview.date, undefined);
    assert.strictEqual(application.interview.location, undefined);
  });

  test("changing only the details of an interview saves them without a new history entry", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting, {
      status: "Interview",
      statusHistory: [{ status: "Applied" }, { status: "Interview" }],
      interview: { date: new Date("2026-12-03T15:00:00Z"), format: "Video call" },
    });
    const save = mockApplication(t, application);

    const result = await changeStatus(posting, application, { status: "Interview", interview: { date: "2026-12-04T15:00:00.000Z", format: "In person", location: "1455 De Maisonneuve W." } });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(result.body.message, "Interview details saved.");
    assert.strictEqual(save.mock.callCount(), 1);
    assert.strictEqual(application.statusHistory.length, 2, "no extra history entry");
    assert.strictEqual(application.interview.format, "In person");
    assert.strictEqual(application.interview.date.toISOString(), "2026-12-04T15:00:00.000Z");
  });

  test("sending the same details again changes nothing", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting, {
      status: "Interview",
      interview: { date: new Date("2026-12-03T15:00:00Z"), format: "Video call" },
    });
    const save = mockApplication(t, application);

    const result = await changeStatus(posting, application, { status: "Interview", interview: { date: "2026-12-03T15:00:00.000Z", format: "Video call" } });

    assert.strictEqual(result.status, 200);
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("a wrong date or format is refused and nothing is saved", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const badDate = await changeStatus(posting, application, { status: "Interview", interview: { date: "next Tuesday-ish" } });
    const badFormat = await changeStatus(posting, application, { status: "Interview", interview: { format: "Carrier pigeon" } });
    const notAnObject = await changeStatus(posting, application, { status: "Interview", interview: "tomorrow" });

    assert.strictEqual(badDate.status, 400);
    assert.strictEqual(badFormat.status, 400);
    assert.strictEqual(notAnObject.status, 400);
    assert.strictEqual(save.mock.callCount(), 0);
    assert.strictEqual(application.status, "Applied");
  });

  test("details can only go with the Interview status", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await changeStatus(posting, application, { status: "Offered", interview: { format: "Video call" } });

    assert.strictEqual(result.status, 400);
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("another recruiter cannot set interview details", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);
    const application = makeApplication(posting);
    const save = mockApplication(t, application);

    const result = await send("PATCH", "/" + posting._id + "/applications/" + application._id, {
      userId: OTHER_RECRUITER, status: "Interview", interview: { format: "Video call" },
    });

    assert.strictEqual(result.status, 403);
    assert.strictEqual(save.mock.callCount(), 0);
  });
});


// ===================================================================
describe("Create job postings", () => {
  // Saving is recorded instead of written, and the posting number comes from a stand-in counter
  function mockCreate(t, nextNumber = 7) {
    const save = t.mock.method(JobPosting.prototype, "save", async function () { return this; });
    const counter = t.mock.method(Counter, "next", async () => nextNumber);
    return { save, counter };
  }

  const NEW_POSTING = {
    title: "Data Analyst",
    company: "Northwind Labs",
    location: "Montreal, QC",
    category: "Data & Analytics",
    description: "Turn data into decisions.",
    requirements: "SQL, Excel",
    contactEmail: "jobs@northwind.com",
    createdBy: OWNER,
  };

  test("publishing a posting gives it the next posting ID", async (t) => {
    const { save, counter } = mockCreate(t, 7);

    const result = await send("POST", "", { ...NEW_POSTING, action: "publish" });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(result.body.message, "Posting published.");
    assert.strictEqual(result.body.posting.status, "published");
    assert.strictEqual(result.body.posting.postingId, "A-000000007");
    assert.strictEqual(counter.mock.callCount(), 1);
    assert.strictEqual(save.mock.callCount(), 1);
    const saved = save.mock.calls[0].this;
    assert.strictEqual(String(saved.createdBy), OWNER, "the posting belongs to the recruiter who created it");
    assert.strictEqual(saved.documents.cv, "required", "a resume is required unless the recruiter changes it");
  });

  test("a draft can be unfinished and gets no posting ID", async (t) => {
    const { save, counter } = mockCreate(t);

    const result = await send("POST", "", { title: "Backend Developer", createdBy: OWNER, action: "draft" });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(result.body.message, "Draft saved.");
    assert.strictEqual(result.body.posting.status, "draft");
    assert.strictEqual(result.body.posting.postingId, null);
    assert.strictEqual(counter.mock.callCount(), 0, "drafts don't use up a posting number");
    assert.strictEqual(save.mock.callCount(), 1);
  });

  test("publishing checks the required fields, without using up a posting number", async (t) => {
    const { save, counter } = mockCreate(t);
    const missingCompany = { ...NEW_POSTING, company: "", action: "publish" };
    const badSalary = { ...NEW_POSTING, salary: { min: 90000, max: 50000, period: "year" }, action: "publish" };

    const noCompany = await send("POST", "", missingCompany);
    const wrongSalary = await send("POST", "", badSalary);

    assert.strictEqual(noCompany.status, 400);
    assert.strictEqual(noCompany.body.message, "Company name is required.");
    assert.strictEqual(wrongSalary.status, 400);
    assert.strictEqual(wrongSalary.body.message, "Minimum salary can't be greater than maximum salary.");
    assert.strictEqual(counter.mock.callCount(), 0);
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("saving a draft again updates the same draft instead of making a new one", async (t) => {
    const draft = makePosting({ status: "draft", postingNumber: undefined, postingId: undefined, company: "" });
    const findById = t.mock.method(JobPosting, "findById", async () => draft);
    const { save } = mockCreate(t);

    const result = await send("POST", "", { ...NEW_POSTING, id: String(draft._id), action: "draft" });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(findById.mock.callCount(), 1);
    assert.strictEqual(String(result.body.posting.id), String(draft._id), "same draft");
    assert.strictEqual(draft.company, "Northwind Labs", "the new details are saved on it");
    assert.strictEqual(save.mock.callCount(), 1);
  });

  test("another recruiter cannot overwrite someone else's draft", async (t) => {
    const draft = makePosting({ status: "draft", postingNumber: undefined, postingId: undefined });
    t.mock.method(JobPosting, "findById", async () => draft);
    const { save } = mockCreate(t);

    const result = await send("POST", "", { ...NEW_POSTING, id: String(draft._id), createdBy: OTHER_RECRUITER, action: "draft" });

    assert.strictEqual(result.status, 403);
    assert.strictEqual(save.mock.callCount(), 0);
  });

  test("the page can't choose its own posting ID or status", async (t) => {
    const { save } = mockCreate(t, 8);

    const result = await send("POST", "", { ...NEW_POSTING, postingId: "A-999999999", postingNumber: 999, status: "archived", action: "publish" });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(result.body.posting.postingId, "A-000000008");
    assert.strictEqual(save.mock.calls[0].this.status, "published");
  });
});

//category tests
describe("Job category", () => {

  function mockCreate(t) {
    const save = t.mock.method(JobPosting.prototype, "save", async function () { return this; });
    t.mock.method(Counter, "next", async () => 9);
    return save;
  }

  // JobPosting.find(filter).select(...).sort(...) returns `postings`; gives back the filter used
  function mockFind(t, postings = []) {
    return t.mock.method(JobPosting, "find", () => ({
      select: () => ({ sort: async () => postings }),
    }));
  }

  test("publishing saves the category the recruiter chose", async (t) => {
    const save = mockCreate(t);

    const result = await send("POST", "", { ...formFields(makePosting()), category: "Health Care", createdBy: OWNER, action: "publish" });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(save.mock.calls[0].this.category, "Health Care");
  });

  test("publishing without a category is rejected", async (t) => {
    const save = mockCreate(t);

    const result = await send("POST", "", { ...formFields(makePosting()), category: "", createdBy: OWNER, action: "publish" });

    assert.strictEqual(result.status, 400);
    assert.strictEqual(result.body.message, "Category is required.");
    assert.strictEqual(save.mock.callCount(), 0, "nothing should be saved");
  });

  test("a category that isn't in the list is rejected", async (t) => {
    const save = mockCreate(t);

    const result = await send("POST", "", { ...formFields(makePosting()), category: "software dev", createdBy: OWNER, action: "publish" });

    assert.strictEqual(result.status, 400);
    assert.strictEqual(result.body.message, "Choose a category from the list.");
    assert.strictEqual(save.mock.callCount(), 0, "nothing should be saved");
  });

  test("a draft can be saved before choosing a category", async (t) => {
    const save = mockCreate(t);

    const result = await send("POST", "", { title: "Nurse", category: "", createdBy: OWNER, action: "draft" });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(save.mock.calls[0].this.category, undefined);
  });

  test("editing a posting can change its category", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);

    const result = await send("PUT", "/" + posting._id, { ...formFields(posting, { category: "Engineering" }), createdBy: OWNER });

    assert.strictEqual(result.status, 200, result.body.message);
    assert.strictEqual(save.mock.callCount(), 1);
    assert.strictEqual(posting.category, "Engineering");
  });

  test("GET /job-postings?category= only asks for published postings in that category", async (t) => {
    const find = mockFind(t, [makePosting()]);

    const result = await send("GET", "?category=" + encodeURIComponent("Software & IT"));

    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body.postings.length, 1);
    assert.deepStrictEqual(find.mock.calls[0].arguments[0], { status: "published", category: "Software & IT" });
  });

  test("GET /job-postings without a category doesn't filter by category", async (t) => {
    const find = mockFind(t);

    await send("GET", "");

    assert.strictEqual(find.mock.calls[0].arguments[0].category, undefined);
  });
});


// ===================================================================
describe("Sign-in sessions on the recruiter routes", () => {

  const NEW_POSTING = {
    title: "Data Analyst",
    company: "Northwind Labs",
    location: "Montreal, QC",
    category: "Data & Analytics",
    description: "Turn data into decisions.",
    requirements: "SQL, Excel",
    contactEmail: "jobs@northwind.com",
  };

  test("every recruiter route answers 401 when nobody is signed in", async (t) => {
    const posting = makePosting();
    const save = mockPosting(t, posting);
    const id = String(posting._id);
    const requests = [
      ["POST", "", { ...NEW_POSTING, action: "publish" }],
      ["PUT", "/" + id, formFields(posting)],
      ["GET", "/recruiter/" + OWNER],
      ["GET", "/manage/" + id],
      ["GET", "/" + id + "/applications"],
      ["PATCH", "/" + id + "/applications/" + new mongoose.Types.ObjectId(), { status: "Interview" }],
      ["PATCH", "/" + id + "/archive", { archived: true }],
    ];

    for (const [method, url, body] of requests) {
      const result = await send(method, url, body, { as: null });
      assert.strictEqual(result.status, 401, method + " " + url + " should need a sign-in");
    }
    assert.strictEqual(save.mock.callCount(), 0, "nothing is saved without a sign-in");
  });

  test("a job seeker account can't use the recruiter routes (403)", async (t) => {
    const posting = makePosting();
    mockPosting(t, posting);

    const create = await send("POST", "", { ...NEW_POSTING, action: "publish" }, { as: OWNER, role: "seeker" });
    const archive = await send("PATCH", "/" + posting._id + "/archive", { archived: true }, { as: OWNER, role: "seeker" });

    assert.strictEqual(create.status, 403);
    assert.strictEqual(archive.status, 403);
  });

  test("a new posting belongs to the signed-in recruiter, whatever createdBy the page sends", async (t) => {
    const save = t.mock.method(JobPosting.prototype, "save", async function () { return this; });
    t.mock.method(Counter, "next", async () => 11);

    const result = await send("POST", "", { ...NEW_POSTING, createdBy: OTHER_RECRUITER, action: "publish" }, { as: OWNER });

    assert.strictEqual(result.status, 201, result.body.message);
    assert.strictEqual(String(save.mock.calls[0].this.createdBy), OWNER);
  });

  test("a recruiter can't list another recruiter's postings", async () => {
    const result = await send("GET", "/recruiter/" + OTHER_RECRUITER, undefined, { as: OWNER });
    assert.strictEqual(result.status, 403);
  });

  test("job seekers can still browse and search postings without signing in", async (t) => {
    t.mock.method(JobPosting, "find", () => ({ select: () => ({ sort: async () => [] }) }));
    t.mock.method(JobPosting, "findOne", async () => makePosting());

    assert.strictEqual((await send("GET", "", undefined, { as: null })).status, 200);
    assert.strictEqual((await send("GET", "/A-000000002", undefined, { as: null })).status, 200);
  });
});
