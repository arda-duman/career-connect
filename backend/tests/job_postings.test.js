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

// Finds a page by file name anywhere under frontend/pages
function findPage(fileName) {
  const matches = allFiles(PAGES_DIR).filter((file) => path.basename(file) === fileName);
  assert.ok(matches.length > 0, fileName + " was not found under frontend/pages");
  return matches[0];
}

function readPage(fileName) {
  return fs.readFileSync(findPage(fileName), "utf8");
}

// A page's HTML plus any of our own scripts it loads (like /backend/seeker.js),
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

// The three sections of the seeker side (My applications is pages/auth/jobs/applications.html)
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
