// Job postings: the job postings API and the pages that show postings and let seekers apply
// (seekerhomepage.html, jobdetail.html, and signing in to use them).
// The Application Analytics and History Dashboard has its own file: dashboard.test.js.
//
// Automated tests run by the CI pipeline (GitHub Actions).
// They don't connect to MongoDB, so they work without the .env file.
// Run them yourself from the backend folder with:  node --test

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const router = require("../job_postings");

// Lists the routes in job_postings.js as "METHOD /path", in order
function listRoutes() {
  return router.stack
    .filter((layer) => layer.route)
    .map((layer) => Object.keys(layer.route.methods)[0].toUpperCase() + " " + layer.route.path);
}

// ---------- FRONTEND HELPERS ----------

const REPO_ROOT = path.join(__dirname, "..", "..");
const PAGES_DIR = path.join(REPO_ROOT, "frontend", "pages");

// Where a link or script on a page points to on disk.
// "/frontend/..." starts at the repo root (how the pages are served);
// "jobdetail.html" or "../auth/login.html" start at the page's own folder.
function resolveLink(pagePath, link) {
  const file = link.split(/[?#]/)[0];
  return file.startsWith("/")
    ? path.join(REPO_ROOT, file)
    : path.resolve(path.dirname(pagePath), file);
}

// Every file under frontend/pages, so the tests still work if a page moves folders
function allFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? allFiles(full) : [full];
  });
}

// A page that only forwards to another address (an old address kept for old links)
const isRedirect = (file) => fs.readFileSync(file, "utf8").includes('http-equiv="refresh"');

// Finds a page by file name anywhere under frontend/pages (skipping redirect pages)
function findPage(fileName) {
  const matches = allFiles(PAGES_DIR).filter((file) => path.basename(file) === fileName && !isRedirect(file));
  assert.ok(matches.length > 0, fileName + " was not found under frontend/pages");
  return matches[0];
}

function readPage(fileName) {
  return fs.readFileSync(findPage(fileName), "utf8");
}

// A page's HTML plus any of our own scripts it loads (like /frontend/js/seeker.js),
// since the shared code (API addresses, sign-in, drafts) lives there
function pageCode(fileName) {
  const pagePath = findPage(fileName);
  const html = fs.readFileSync(pagePath, "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((src) => !/^(https?:|\/\/)/.test(src))
    .map((src) => fs.readFileSync(resolveLink(pagePath, src), "utf8"));
  return [html, ...scripts].join("\n");
}

// The three sections of the seeker side (all in frontend/pages/seeker/)
const SEEKER_PAGES = ["seekerhomepage.html", "applications.html", "activity.html"];


// ---------- JOB POSTINGS API ----------

test("recruiters can create job postings (POST /job-postings)", () => {
  assert.ok(listRoutes().includes("POST /"), "POST / route is missing");
});

test("job seekers can list job postings (GET /job-postings)", () => {
  assert.ok(listRoutes().includes("GET /"), "GET / route is missing");
});

test("job seekers can open one posting by its ID (GET /job-postings/:postingId)", () => {
  assert.ok(listRoutes().includes("GET /:postingId"), "GET /:postingId route is missing");
});

test("the list route comes before the posting ID route", () => {
  const routes = listRoutes();
  assert.ok(
    routes.indexOf("GET /") < routes.indexOf("GET /:postingId"),
    "GET / must be defined before GET /:postingId"
  );
});


// ---------- JOB SEEKER PAGES ----------

test("the job seeker pages exist and use the job postings API", () => {
  for (const file of ["seekerhomepage.html", "jobdetail.html"]) {
    assert.ok(pageCode(file).includes("/job-postings"), file + " does not call the /job-postings API");
  }
});

test("the job page lets seekers apply and update their profile", () => {
  const html = readPage("jobdetail.html");
  assert.ok(html.includes("/applications`") || html.includes('/applications"'),
    "jobdetail.html does not submit to POST /applications");
  assert.ok(html.includes("/profile/"), "jobdetail.html does not use the /profile API");
  assert.ok(html.includes('id="apply-form"'), "jobdetail.html is missing the application form");
});

test("job posting text is shown safely (never inserted as HTML)", () => {
  // Posting data comes from recruiters, so the pages must not put it into innerHTML.
  // Fixed icon shapes (ICONS[...], or a constant like BELL_ICON) and emptying a list (innerHTML = "") are fine.
  for (const file of [...SEEKER_PAGES, "jobdetail.html"]) {
    const risky = pageCode(file)
      .split("\n")
      .filter((line) => line.includes("innerHTML") && !/innerHTML\s*=\s*(""|ICONS\[|[A-Z][A-Z0-9_]*_ICON\b)/.test(line));
    assert.deepStrictEqual(risky, [], file + " sets innerHTML with data:\n" + risky.join("\n"));
  }
});


// ---------- SIGNING IN ----------

test("the login page has a Stay signed in option", () => {
  const html = readPage("login.html");
  assert.ok(html.includes('id="remember"'), "login.html is missing the Stay signed in checkbox");
  assert.ok(html.includes('localStorage.setItem("user"'), "Stay signed in should save the user in localStorage");
  assert.ok(html.includes('sessionStorage.setItem("currentUser"'), "a normal login should save the user in sessionStorage");
});

test("signed-in pages work with both Stay signed in and a normal login", () => {
  for (const file of [...SEEKER_PAGES, "jobdetail.html", "profile-management.html"]) {
    const html = pageCode(file);
    assert.ok(html.includes('localStorage.getItem("user")'), file + " ignores Stay signed in (localStorage)");
    assert.ok(html.includes('sessionStorage.getItem("currentUser")'), file + " ignores a normal login (sessionStorage)");
  }
});


// Dashboard pages (My applications, Activity, sidebar links, Save for later and broken links)
// are tested in dashboard.test.js.



// ---------- USABILITY: JOB CARDS AND THE APPLY FORM ----------

const Analytics = require(path.join(REPO_ROOT, "frontend", "js", "analytics.js"));

test("'New' is only shown for postings from the last 2 days", () => {
  const now = new Date(2026, 10, 24, 12);
  const daysAgo = days => new Date(now.getTime() - days * 86400000).toISOString();
  assert.strictEqual(Analytics.isNewPosting(daysAgo(0.5), now), true);
  assert.strictEqual(Analytics.isNewPosting(daysAgo(1.9), now), true);
  assert.strictEqual(Analytics.isNewPosting(daysAgo(2), now), false);
  assert.strictEqual(Analytics.isNewPosting(daysAgo(6), now), false);
  assert.strictEqual(Analytics.isNewPosting(null, now), false);
  assert.ok(readPage("seekerhomepage.html").includes("Analytics.isNewPosting(job.createdAt)"));
});

test("deadlines in the next 7 days say how soon they close", () => {
  const now = new Date(2026, 10, 24, 13);   // Nov 24, 1 p.m.
  const text = deadline => Analytics.deadlineInfo(deadline, now);
  assert.deepStrictEqual(text("2026-11-24"), { text: "Closes today", soon: true });
  assert.deepStrictEqual(text("2026-11-25"), { text: "Closes tomorrow", soon: true });
  assert.deepStrictEqual(text("2026-12-01"), { text: "Closes in 7 days", soon: true });
  assert.deepStrictEqual(text("2026-12-20T00:00:00Z"), { text: "Apply by Dec 20", soon: false });
  assert.strictEqual(text("2026-11-23").closed, true);
  assert.strictEqual(text(null), null);
  assert.strictEqual(text("not a date"), null);
  assert.ok(readPage("seekerhomepage.html").includes('"is-deadline" + (deadline.soon ? " is-soon" : "")'));
});

test("job cards don't show the posting ID (the 'Have a posting ID?' box covers it)", () => {
  const page = readPage("seekerhomepage.html");
  const card = page.slice(page.indexOf("function makeJobItem"), page.indexOf("// ---------- FAVORITES"));
  assert.ok(!card.includes('"ID " + job.postingId'), "the posting ID shouldn't be on the card");
  assert.ok(page.includes('id="id-form"'), "the posting ID search should still be there");
});

test("a job with an unfinished application says so and opens the filled-in form", () => {
  const page = readPage("seekerhomepage.html");
  assert.ok(page.includes('const myDrafts = userId && !isRecruiter ? loadDrafts() : {};'));
  assert.ok(page.includes('(draft ? "&apply=1" : "")'), "the card should go straight back to the form");
  assert.ok(page.includes('"Unfinished application"') && page.includes('draft ? "Continue" : "View details"'));
});

test("the apply form shows a complete profile as a short summary with Edit", () => {
  const html = readPage("jobdetail.html");
  assert.ok(html.includes('id="profile-summary"') && html.includes('id="profile-edit-btn"'), "missing the summary and its Edit button");
  assert.ok(html.includes('<div id="profile-fields">'), "the profile fields should be grouped so they can be hidden");
  assert.ok(html.includes("const showSummary = !editingProfile && profileComplete();"), "summary only when name and email are filled in");
  assert.ok(html.includes("if (profileFields.contains(firstBad)) showProfileFields(false);"), "an error in a profile field should open the fields");
  assert.ok(html.includes("if (Object.keys(draft.profileEdits || {}).length) showProfileFields(false);"), "a draft with profile changes should open the fields");
});

test("the apply form checks the resume setting that job postings actually save (documents.cv)", () => {
  const html = readPage("jobdetail.html");
  assert.ok(html.includes("return docs.cv || docs.resume || \"optional\";"));
  assert.ok(html.includes("const resumeSetting = resumeRequirement();"));
  assert.ok(require(path.join(__dirname, "..", "models", "job_posting.js")).schema.path("documents.cv"),
    "job postings should still have documents.cv");
});


// ---------- SEARCH BY KEYWORD AND FILTER BY LOCATION ----------

test("keyword search also looks in the requirements, and ignores accents and case", () => {
  const job = { title: "Web Developer", company: "Northwind", location: "Montréal, QC", requirements: "React and Node.js", description: "Build our portal." };
  assert.strictEqual(Analytics.matchesKeywords(job, "react"), true, "a skill only in the requirements should be found");
  assert.strictEqual(Analytics.matchesKeywords(job, "MONTREAL developer"), true, "accents and case shouldn't matter");
  assert.strictEqual(Analytics.matchesKeywords(job, "react python"), false, "every word typed must be there");
  assert.strictEqual(Analytics.matchesKeywords(job, "   "), true, "an empty search shows everything");
  assert.ok(readPage("seekerhomepage.html").includes("return Analytics.matchesKeywords(job, searchText);"));
});

test("the Location filter lists each city once, with how many jobs, A to Z", () => {
  const jobs = [
    { location: "Montreal, QC" }, { location: "Montréal, QC" }, { location: "Montreal, QC" },
    { location: "Laval, QC" }, { location: "Toronto, ON" }, { location: "" }, {}
  ];
  assert.deepStrictEqual(Analytics.locationOptions(jobs), [
    { key: "laval", label: "Laval, QC", count: 1 },
    { key: "montreal", label: "Montreal, QC", count: 3 },
    { key: "toronto", label: "Toronto, ON", count: 1 }
  ]);
  assert.strictEqual(Analytics.cityKey("Montréal, QC"), Analytics.cityKey("montreal"));
  assert.deepStrictEqual(Analytics.locationOptions(undefined), []);
});

test("the Location filter sits with the other filters and is cleared by Clear filters", () => {
  const page = readPage("seekerhomepage.html");
  assert.ok(page.includes('<label class="visually-hidden" for="location-filter">Location</label>'), "the filter needs a label for screen readers");
  assert.ok(page.includes("Analytics.cityKey(job.location) === locationSelect.value"), "jobs should be filtered by city");
  assert.ok(page.includes("return locationOk && categoryOk && typeOk && workplaceOk;"), "location works together with the other filters");
  const clear = page.slice(page.indexOf('getElementById("show-all").addEventListener'));
  assert.ok(clear.includes('locationSelect.value = "";'), "Clear filters should reset the location");
});




// ---------- JOB CATEGORY ----------

const JobPosting = require("../models/job_posting");

// A posting with every field needed to publish, plus whatever is passed in
function postingWith(fields) {
  return new JobPosting({
    status: "published", title: "Web Developer", company: "Northwind", location: "Montreal, QC",
    description: "Build our portal.", requirements: "React", contactEmail: "jobs@northwind.ca",
    ...fields,
  });
}

test("a published posting needs a category from the list", async () => {
  await assert.doesNotReject(postingWith({ category: "Software & IT" }).validate());
  await assert.rejects(postingWith({}).validate(), /Category is required/);
  await assert.rejects(postingWith({ category: "software dev" }).validate(), /Choose a category from the list/);
});

test("a draft can be saved without a category", async () => {
  await assert.doesNotReject(new JobPosting({ status: "draft", title: "Web Developer" }).validate());
});

test("the recruiter form offers exactly the categories the database accepts", () => {
  const html = readPage("create-job-posting.html");
  const select = html.slice(html.indexOf('<select id="category"'), html.indexOf("</select>", html.indexOf('<select id="category"')));
  const options = [...select.matchAll(/<option>([^<]+)<\/option>/g)].map((match) => match[1].replace(/&amp;/g, "&"));
  assert.deepStrictEqual(options, JobPosting.CATEGORIES);
  assert.ok(html.includes('category: formData.get("category") || undefined,'), "the form should send the category");
  assert.ok(html.includes('setValue("category", posting.category);'), "editing a posting should show its category");
});

test("seekers can filter by category, and keyword search looks in the category", () => {
  const page = readPage("seekerhomepage.html");
  assert.ok(page.includes('<label class="visually-hidden" for="category-filter">Category</label>'), "the filter needs a label for screen readers");
  assert.ok(page.includes("job.category === categorySelect.value"), "jobs should be filtered by category");
  const clear = page.slice(page.indexOf('getElementById("show-all").addEventListener'));
  assert.ok(clear.includes('categorySelect.value = "";'), "Clear filters should clear the category");
  assert.strictEqual(Analytics.matchesKeywords({ title: "Analyst", category: "Finance & Accounting" }, "finance"), true);
});

// ---------- NAVIGATION ----------
test("signed out, the header offers Sign in and Register instead of Log out", () => {
  const seekerJs = fs.readFileSync(path.join(REPO_ROOT, "frontend", "js", "seeker.js"), "utf8");
  assert.ok(seekerJs.includes("if (!user) showSignedOutHeader();"), "Jobs, My applications and Activity");
  assert.ok(readPage("jobdetail.html").includes('const signIn = el("a", "Sign in", "cc-logout");'), "the job page");
});

test("after signing in, seekers come back to the page they were on (only our own pages)", () => {
  const html = readPage("login.html");
  const match = html.match(/const ownPage = (\/.*\/);/);
  assert.ok(match, "login.html should check the page to come back to");
  const ownPage = eval(match[1]);
  const accepted = next => ownPage.test(next) && !next.includes("..", 3);
  for (const next of ["jobs/applications.html", "../seeker/activity.html", "../seeker/jobdetail.html?id=A-000000005&apply=1"]) {
    assert.ok(accepted(next), next + " should be accepted");
  }
  for (const next of ["https://example.com", "//example.com/x.html", "../seeker/../../../x.html", "javascript:alert(1)", "../recruiter/my-postings.html"]) {
    assert.ok(!accepted(next), next + " should be refused");
  }
});

test("the job page's back link returns to where the job was opened from", () => {
  const html = readPage("jobdetail.html");
  for (const text of ["Back to My applications", "Back to Activity", "Back to jobs"]) {
    assert.ok(html.includes('text: "' + text + '"'), "missing " + text);
  }
  assert.ok(html.includes("referrer.origin === window.location.origin"), "only pages from this site count");
});

test("the profile page has the Jobs / Applications / Activity links on phones too", () => {
  const html = readPage("profile-management.html");
  assert.ok(!/\.summary-links\s*\{\s*display:\s*none/.test(html), "the shortcuts shouldn't be hidden on small screens");
  assert.ok(html.includes('<span class="link-short">Jobs</span>'));
});



// ---------- REPOSITORY LAYOUT (Sprint 4 clean-up) ----------

test("the job seeker pages and their shared code are in the frontend folders", () => {
  for (const file of ["seekerhomepage.html", "jobdetail.html", "applications.html", "activity.html"]) {
    assert.ok(fs.existsSync(path.join(PAGES_DIR, "seeker", file)), file + " should be in frontend/pages/seeker/");
  }
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "frontend", "js", "seeker.js")), "seeker.js is frontend code: frontend/js/");
  assert.ok(!fs.existsSync(path.join(REPO_ROOT, "backend", "seeker.js")), "backend/seeker.js should be removed");
});

test("the old My applications address forwards to the new one (old notifications keep working)", () => {
  const old = path.join(PAGES_DIR, "auth", "jobs", "applications.html");
  const html = fs.readFileSync(old, "utf8");
  assert.ok(html.includes('content="0; url=/frontend/pages/seeker/applications.html"'));
  assert.ok(html.includes('window.location.replace("/frontend/pages/seeker/applications.html" + window.location.search + window.location.hash)'));
  const triggers = fs.readFileSync(path.join(__dirname, "..", "notification_triggers.js"), "utf8");
  assert.ok(triggers.includes('seekerApplications: "/frontend/pages/seeker/applications.html"'), "new notifications should use the new address");
});
