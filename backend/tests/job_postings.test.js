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

const PAGES_DIR = path.join(__dirname, "..", "..", "frontend", "pages");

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

// A page's HTML plus any of our own scripts it loads (like ../../js/seeker.js),
// since the shared code (API addresses, sign-in, drafts) lives there
function pageCode(fileName) {
  const pagePath = findPage(fileName);
  const html = fs.readFileSync(pagePath, "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((src) => !/^(https?:|\/\/)/.test(src))
    .map((src) => fs.readFileSync(path.resolve(path.dirname(pagePath), src), "utf8"));
  return [html, ...scripts].join("\n");
}

const SEEKER_PAGES = ["seekerhomepage.html", "myapplications.html", "activity.html"];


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

test("My applications and Activity are their own pages and load the seeker's applications", () => {
  for (const file of ["myapplications.html", "activity.html"]) {
    assert.ok(pageCode(file).includes("/applications/user/"), file + " does not load /applications/user/:id");
  }
  assert.ok(readPage("myapplications.html").includes('id="apps-list"'), "myapplications.html is missing the applications list");
  assert.ok(readPage("activity.html").includes('id="week-chart"'), "activity.html is missing the weekly chart");
});

test("every seeker page links to all three sections and marks its own", () => {
  for (const file of SEEKER_PAGES) {
    const html = readPage(file);
    for (const target of SEEKER_PAGES) {
      assert.ok(html.includes('href="' + target + '"'), file + " has no link to " + target);
    }
    const current = html.match(/<a class="cc-tab" href="([^"]+)" aria-current="page">/);
    assert.ok(current && current[1] === file, file + " should mark its own link as the current page");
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
  // Fixed icon shapes (ICONS) and emptying a list (innerHTML = "") are fine.
  for (const file of [...SEEKER_PAGES, "jobdetail.html"]) {
    const risky = pageCode(file)
      .split("\n")
      .filter((line) => line.includes("innerHTML") && !/innerHTML\s*=\s*(""|ICONS\[)/.test(line));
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


// ---------- SAVE FOR LATER ----------

test("unfinished applications are saved and listed under the same name", () => {
  // jobdetail.html saves drafts and myapplications.html lists them; both must use the same key
  for (const file of ["jobdetail.html", "myapplications.html"]) {
    assert.ok(pageCode(file).includes('"cc_drafts_"'), file + " does not use the cc_drafts_ storage key");
  }
  assert.ok(readPage("jobdetail.html").includes('id="save-draft-btn"'), "jobdetail.html is missing Save for later");
  assert.ok(readPage("myapplications.html").includes('id="drafts-list"'), "myapplications.html is missing the Unfinished section");
});


// ---------- LINKS ----------

test("links between the seeker pages point to files that exist", () => {
  const pages = [...SEEKER_PAGES, "jobdetail.html", "login.html", "profile-management.html"];
  const broken = [];

  for (const file of pages) {
    const pagePath = findPage(file);
    const html = fs.readFileSync(pagePath, "utf8");

    // href="..." and src="..." in the HTML (not inside the JavaScript)
    for (const match of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      const link = match[1];

      // Only check links to our own files, relative to the page
      if (/^(https?:|mailto:|tel:|#|\/|data:|javascript:)/.test(link) || link.includes("${")) continue;

      const target = path.resolve(path.dirname(pagePath), link.split(/[?#]/)[0]);
      if (!fs.existsSync(target)) {
        broken.push(file + " → " + link);
      }
    }
  }

  assert.deepStrictEqual(broken, [], "Broken links:\n" + broken.join("\n"));
});
