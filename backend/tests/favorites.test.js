// Tests for Favorites (saved jobs): job seekers save postings with a heart and
// see only those with the "Saved" filter on Current job postings.
// The logic is in frontend/js/favorites.js; the pages are seekerhomepage.html and jobdetail.html.
//
// Run by the CI pipeline (GitHub Actions). No database, no extra packages.
// Run them yourself from the backend folder with:  node --test

const { describe, test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const Favorites = require(path.join(REPO_ROOT, "frontend", "js", "favorites.js"));

const read = (...parts) => fs.readFileSync(path.join(REPO_ROOT, ...parts), "utf8");
const homePage = () => read("frontend", "pages", "seeker", "seekerhomepage.html");
const jobPage = () => read("frontend", "pages", "seeker", "jobdetail.html");

// A stand-in for the browser's localStorage
function fakeStorage(start = {}) {
  const data = { ...start };
  return {
    data,
    getItem: key => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); }
  };
}

const NOW = new Date("2026-11-16T20:00:00Z");
const JOB_A = { postingId: "A-000000001", title: "Web Developer", company: "Northwind", location: "Montreal", description: "long text" };
const JOB_B = { postingId: "A-000000002", title: "Data Analyst", company: "Contoso", location: "Laval" };
const JOB_C = { postingId: "A-000000003", title: "IT Support", company: "Fabrikam" };


describe("Save a job with the heart", () => {
  test("clicking the heart saves the job, clicking again removes it", () => {
    const first = Favorites.toggle({}, JOB_A, NOW);
    assert.strictEqual(first.saved, true);
    assert.strictEqual(Favorites.isFavorite(first.favorites, JOB_A.postingId), true);

    const second = Favorites.toggle(first.favorites, JOB_A, NOW);
    assert.strictEqual(second.saved, false);
    assert.strictEqual(Favorites.isFavorite(second.favorites, JOB_A.postingId), false);
    assert.strictEqual(Favorites.count(second.favorites), 0);
  });

  test("a saved job keeps its title, company, location and when it was saved", () => {
    const { favorites } = Favorites.toggle({}, JOB_A, NOW);
    assert.deepStrictEqual(favorites[JOB_A.postingId], {
      postingId: "A-000000001", title: "Web Developer", company: "Northwind",
      location: "Montreal", savedAt: "2026-11-16T20:00:00.000Z"
    });
  });

  test("saving doesn't change the previous list, and a job without a posting ID can't be saved", () => {
    const before = {};
    Favorites.toggle(before, JOB_A, NOW);
    assert.deepStrictEqual(before, {});
    const result = Favorites.toggle({}, { title: "No ID" }, NOW);
    assert.strictEqual(result.saved, false);
    assert.strictEqual(Favorites.count(result.favorites), 0);
  });

  test("every posting card on Current job postings has a heart (signed-in seekers)", () => {
    const page = homePage();
    assert.ok(page.includes('<script src="/frontend/js/favorites.js"></script>'), "seekerhomepage.html should load favorites.js");
    assert.ok(page.includes("actions.appendChild(makeFavButton(job))"), "posting cards should get a heart button");
    assert.ok(page.includes('setAttribute("aria-pressed"'), "the heart should say whether the job is saved (screen readers)");
  });

  test("the job page has a Save job button using the same list", () => {
    const page = jobPage();
    assert.ok(page.includes('<script src="/frontend/js/favorites.js"></script>'), "jobdetail.html should load favorites.js");
    assert.ok(page.includes('id="fav-btn"'), "jobdetail.html is missing the Save job button");
    assert.ok(page.includes("setupFavorite();"), "the Save job button should be set up once the job is loaded");
  });
});


describe("Favorites are kept for each seeker", () => {
  test("they're saved under cc_favorites_<userId> and loaded back", () => {
    const storage = fakeStorage();
    const { favorites } = Favorites.toggle({}, JOB_A, NOW);
    assert.strictEqual(Favorites.save(storage, "user1", favorites), true);
    assert.ok("cc_favorites_user1" in storage.data);
    assert.deepStrictEqual(Favorites.load(storage, "user1"), favorites);
  });

  test("each seeker has their own list", () => {
    const storage = fakeStorage();
    Favorites.save(storage, "user1", Favorites.toggle({}, JOB_A, NOW).favorites);
    assert.deepStrictEqual(Favorites.load(storage, "user2"), {});
  });

  test("nothing is saved when nobody is logged in", () => {
    const storage = fakeStorage();
    assert.strictEqual(Favorites.save(storage, null, { x: {} }), false);
    assert.deepStrictEqual(storage.data, {});
    assert.deepStrictEqual(Favorites.load(storage, undefined), {});
  });

  test("broken or blocked storage never breaks the page", () => {
    assert.deepStrictEqual(Favorites.load(fakeStorage({ cc_favorites_u: "{not json" }), "u"), {});
    assert.deepStrictEqual(Favorites.load(fakeStorage({ cc_favorites_u: "[1,2]" }), "u"), {});
    assert.deepStrictEqual(Favorites.load(null, "u"), {});
    const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
    assert.strictEqual(Favorites.save(full, "u", {}), false);
  });

  test("the pages use the same seeker ID as the rest of the seeker side", () => {
    assert.ok(homePage().includes("const userId = user && (user.id || user._id);"));
    assert.ok(jobPage().includes("const userId = user && (user.id || user._id);"));
  });
});


describe("See only my saved jobs", () => {
  const jobs = [JOB_A, JOB_B, JOB_C];
  const favorites = Favorites.toggle(Favorites.toggle({}, JOB_C, NOW).favorites, JOB_A, NOW).favorites;

  test("the Saved filter shows only saved jobs, in the list's order", () => {
    assert.deepStrictEqual(Favorites.onlySaved(jobs, favorites).map(job => job.postingId), ["A-000000001", "A-000000003"]);
    assert.deepStrictEqual(Favorites.onlySaved(jobs, {}), []);
    assert.deepStrictEqual(Favorites.onlySaved(undefined, favorites), []);
  });

  test("the Saved pill shows how many jobs are saved", () => {
    assert.strictEqual(Favorites.count(favorites), 2);
    assert.strictEqual(Favorites.count(undefined), 0);
    const page = homePage();
    assert.ok(page.includes('id="saved-only"') && page.includes('id="saved-count"'), "missing the Saved filter and its count");
  });

  test("the Saved filter works together with search, the posting ID box and the other filters", () => {
    const page = homePage();
    const filter = page.slice(page.indexOf("function filterShownJobs"), page.indexOf("async function loadMyApplications"));
    assert.ok(filter.includes("Favorites.onlySaved(allJobs, favorites)"), "Saved should narrow the list");
    assert.ok(filter.includes("matchesSearch(job, searchText) && matchesId(job, idText) && matchesPills(job)"),
      "search, posting ID and pills should still apply to saved jobs");
  });

  test("Clear filters turns Saved off too", () => {
    const page = homePage();
    const clear = page.slice(page.indexOf('getElementById("show-all")'));
    assert.ok(clear.includes("savedOnly = false;"));
  });

  test("with no saved jobs the list explains how to save one", () => {
    assert.ok(homePage().includes("Click the heart on a posting to save it."));
  });
});
