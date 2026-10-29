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

test("the job seeker pages exist and use the job postings API", () => {
  const pages = path.join(__dirname, "..", "..", "frontend", "pages");
  for (const file of ["seekerhomepage.html", "jobdetail.html"]) {
    const html = fs.readFileSync(path.join(pages, file), "utf8");
    assert.ok(html.includes("/job-postings"), file + " does not call the /job-postings API");
  }
});