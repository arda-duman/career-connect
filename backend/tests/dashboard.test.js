// Tests for the Application Analytics and History Dashboard.
// User stories: GitHub Issues (US-1 to US-11).
// Each test name starts with the acceptance criterion it checks (AC-x.y).
//
// Run by the CI pipeline (GitHub Actions). No database, no extra packages.
// Run them yourself from the backend folder with:  node --test

const { describe, test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const Analytics = require(path.join(REPO_ROOT, "frontend", "js", "analytics.js"));

const read = (...parts) => fs.readFileSync(path.join(REPO_ROOT, ...parts), "utf8");
const readFrontend = (...parts) => read("frontend", ...parts);
const historyPage = () => readFrontend("pages", "auth", "jobs", "applications.html");   // My applications
const activityPage = () => readFrontend("pages", "seeker", "activity.html");
const jobPage = () => readFrontend("pages", "seeker", "jobdetail.html");
const seekerCss = () => readFrontend("css", "seeker.css");
const seekerJs = () => read("backend", "seeker.js");                                      // shared seeker page code

// The three seeker pages, linked by the sidebar
const SEEKER_PAGES = {
  "seekerhomepage.html": path.join(REPO_ROOT, "frontend", "pages", "seeker", "seekerhomepage.html"),
  "applications.html": path.join(REPO_ROOT, "frontend", "pages", "auth", "jobs", "applications.html"),
  "activity.html": path.join(REPO_ROOT, "frontend", "pages", "seeker", "activity.html")
};

// Where a link on a page points to on disk.
// "/frontend/..." starts at the repo root (how the pages are served);
// "jobdetail.html" or "../auth/login.html" start at the page's own folder.
function resolveLink(pagePath, link) {
  const file = link.split(/[?#]/)[0];
  return file.startsWith("/") ? path.join(REPO_ROOT, file) : path.resolve(path.dirname(pagePath), file);
}


// ---------- TEST DATA ----------
// "Today" is fixed so the results never depend on when CI runs.
// Wednesday, November 18, 2026 at noon. This week starts Monday, November 16.

const NOW = new Date(2026, 10, 18, 12, 0);

// A local date: day(2026, 11, 16) = November 16, 2026 at the given hour
function day(year, month, date, hour = 10) {
  return new Date(year, month - 1, date, hour, 0).toISOString();
}

function app(id, applied, status, history = [], extra = {}) {
  return {
    applicationId: id,
    createdAt: applied,
    status,
    statusHistory: history.map(([changeStatus, changedAt, note]) => ({ status: changeStatus, changedAt, note })),
    // Same shape as GET /applications/user/:id (job populated with title, company, location, postingId)
    job: { _id: "db-" + id, postingId: "P-" + id, title: "Job " + id, company: "Company " + id, location: "Montreal" },
    answers: [{ question: "Allowed to work in Canada?", answer: "yes" }],
    ...extra
  };
}

// 8 applications covering every status
const APPS = [
  app("A", day(2026, 11, 17), "Applied"),                                              // this week
  app("B", day(2026, 11, 16), "Under Review", [["Applied", day(2026, 11, 16)], ["Under Review", day(2026, 11, 17)]]), // this week
  app("C", day(2026, 11, 10), "Interview", [["Applied", day(2026, 11, 10)], ["Interview", day(2026, 11, 14)]]),      // last week, reply after 4 days
  app("D", day(2026, 11, 9), "Rejected", [["Applied", day(2026, 11, 9)], ["Rejected", day(2026, 11, 11)]]),          // last week, reply after 2 days
  app("E", day(2026, 11, 12), "Under Review"),                                           // last week
  app("F", day(2026, 10, 20), "Offered", [["Interview", day(2026, 10, 26)], ["Offered", day(2026, 11, 2)]]),          // reply after 6 days
  app("G", day(2026, 10, 5), "Rejected", [["Interview", day(2026, 10, 13)], ["Rejected", day(2026, 10, 20)]]),        // reply after 8 days
  app("H", day(2026, 7, 1), "Applied")                                                 // more than 12 weeks ago
];


// ---------- US-1: VIEW MY APPLICATION HISTORY ----------

describe("US-1 View my application history", () => {
  test("AC-1.1 My applications loads the seeker's applications from GET /applications/user/:id", () => {
    assert.ok(seekerJs().includes('"/applications/user/"'), "seeker.js should know the /applications/user/ route");
    assert.ok(historyPage().includes("fetchApplications()"), "applications.html (My applications) should load the applications");
    assert.ok(historyPage().includes('id="apps-list"'), "applications.html (My applications) needs the applications list");
  });

  test("AC-1.2 applications are sorted newest first", () => {
    const order = Analytics.sortNewestFirst(APPS).map(a => a.applicationId);
    assert.deepStrictEqual(order, ["A", "B", "E", "C", "D", "F", "G", "H"]);
    assert.ok(historyPage().includes("Analytics.sortNewestFirst(shown)"),
      "applications.html (My applications) should show the applications newest first (after the status filter)");
  });

  test("AC-1.2 sorting doesn't change the original list", () => {
    const before = APPS.map(a => a.applicationId);
    Analytics.sortNewestFirst(APPS);
    assert.deepStrictEqual(APPS.map(a => a.applicationId), before);
  });

  test("AC-1.3 each application shows the job title, company, date applied and status", () => {
    const page = historyPage();
    for (const piece of ["job.title", "job.company", '"Applied "', "app.status", '"cc-badge"']) {
      assert.ok(page.includes(piece), "application cards should show " + piece);
    }
  });

  test("AC-1.4 each application shows the answers and the cover letter that were sent", () => {
    const page = historyPage();
    assert.ok(page.includes("Your answers"), "cards should list the answers");
    assert.ok(page.includes('"Cover letter"'), "cards should show the cover letter");
    assert.ok(page.includes("No cover letter was sent."), "cards should say when there was no cover letter");
  });

  test("AC-1.5 each application links to its job posting", () => {
    const page = historyPage();
    assert.ok(page.includes('DETAIL_PAGE + "?id=" + encodeURIComponent(job.postingId)'),
      "View job should open jobdetail.html?id=<postingId>");
    assert.ok(seekerJs().includes('const DETAIL_PAGE = "/frontend/pages/seeker/jobdetail.html"'));
    assert.ok(fs.existsSync(path.join(REPO_ROOT, "frontend", "pages", "seeker", "jobdetail.html")), "jobdetail.html should exist");
  });

  test("AC-1.6 an application with no status counts as Applied", () => {
    assert.strictEqual(Analytics.statusOf({}), "Applied");
    assert.strictEqual(Analytics.statusOf({ status: "" }), "Applied");
    assert.strictEqual(Analytics.statusOf({ status: "Interview" }), "Interview");
  });
});


// ---------- US-2: FOLLOW THE STATUS OF EACH APPLICATION ----------

describe("US-2 Follow the status of each application", () => {
  const outOfOrder = app("X", day(2026, 11, 1), "Interview", [
    ["Interview", day(2026, 11, 9), "Bring your portfolio"],
    ["Applied", day(2026, 11, 1)],
    ["Under Review", day(2026, 11, 3)]
  ]);

  test("AC-2.1 status changes are put in date order, oldest first", () => {
    const order = Analytics.sortedHistory(outOfOrder).map(c => c.status);
    assert.deepStrictEqual(order, ["Applied", "Under Review", "Interview"]);
    assert.ok(historyPage().includes("Analytics.sortedHistory(app)"),
      "applications.html (My applications) should show the history in date order");
  });

  test("AC-2.2 the latest update is the most recent change, with its note", () => {
    const latest = Analytics.latestChange(outOfOrder);
    assert.strictEqual(latest.status, "Interview");
    assert.strictEqual(latest.note, "Bring your portfolio");
    assert.ok(historyPage().includes('"Latest: "'), "cards should show the latest update");
  });

  test("AC-2.3 an application with no status changes has no latest update", () => {
    assert.strictEqual(Analytics.latestChange(app("Y", day(2026, 11, 1), "Applied")), null);
    assert.strictEqual(Analytics.latestChange({}), null);
    assert.deepStrictEqual(Analytics.sortedHistory({}), []);
  });

  test("AC-2.4 every status has its own colour on the badge and the card", () => {
    const css = seekerCss();
    for (const status of ["Under Review", "Interview", "Offered", "Rejected", "Unfinished"]) {
      assert.ok(css.includes('.cc-badge[data-status="' + status + '"]'), "missing badge colour for " + status);
      assert.ok(css.includes('.app-card[data-status="' + status + '"]'), "missing card colour for " + status);
    }
  });
});


// ---------- US-3: STATUS BREAKDOWN ----------

describe("US-3 See a breakdown of my application statuses", () => {
  const breakdown = Analytics.statusBreakdown(APPS);

  test("AC-3.1 each status has a count and a whole-number percentage", () => {
    assert.deepStrictEqual(breakdown, [
      { status: "Applied", count: 2, percent: 25 },
      { status: "Under Review", count: 2, percent: 25 },
      { status: "Interview", count: 1, percent: 13 },
      { status: "Offered", count: 1, percent: 13 },
      { status: "Rejected", count: 2, percent: 25 }
    ]);
  });

  test("AC-3.2 statuses are in the model's order, whatever order the applications come in", () => {
    const model = read("backend", "models", "Application.js");
    const statuses = JSON.parse(model.match(/const STATUSES = (\[[^\]]*\])/)[1]);
    assert.deepStrictEqual(Analytics.STATUS_ORDER, statuses, "analytics.js should use the same statuses as the Application model");
    const reversed = Analytics.statusBreakdown(APPS.slice().reverse()).map(row => row.status);
    assert.deepStrictEqual(reversed, ["Applied", "Under Review", "Interview", "Offered", "Rejected"]);
  });

  test("AC-3.3 statuses with no applications are left out", () => {
    const onlyTwo = Analytics.statusBreakdown([APPS[2], APPS[3]]).map(row => row.status);
    assert.deepStrictEqual(onlyTwo, ["Interview", "Rejected"]);
  });

  test("AC-3.4 an unknown status is still shown, after the known ones", () => {
    const rows = Analytics.statusBreakdown([APPS[0], app("Z", day(2026, 11, 1), "Withdrawn")]);
    assert.deepStrictEqual(rows.map(row => row.status), ["Applied", "Withdrawn"]);
  });

  test("AC-3.5 the counts add up to the total number of applications", () => {
    const sum = breakdown.reduce((total, row) => total + row.count, 0);
    assert.strictEqual(sum, APPS.length);
  });

  test("AC-3.6 Applied and Under Review count as pending", () => {
    assert.deepStrictEqual(Analytics.PENDING, ["Applied", "Under Review"]);
    assert.strictEqual(Analytics.summary(APPS, NOW).pending, 4);
  });

  test("AC-3.1 the Activity page draws the breakdown from analytics.js", () => {
    assert.ok(activityPage().includes("Analytics.statusBreakdown(apps)"));
    assert.ok(activityPage().includes('id="status-bars"'));
  });

  test("AC-3.3 an empty list gives an empty breakdown", () => {
    assert.deepStrictEqual(Analytics.statusBreakdown([]), []);
  });
});


// ---------- US-4: APPLICATIONS SUBMITTED OVER TIME ----------

describe("US-4 See applications submitted over time", () => {
  const weeks = Analytics.weeklyCounts(APPS, NOW, 12);

  test("AC-4.1 12 weeks, oldest first, ending with the current week", () => {
    assert.strictEqual(weeks.length, 12);
    assert.strictEqual(weeks[11].start.getTime(), new Date(2026, 10, 16).getTime(), "last week shown should be this week");
    assert.strictEqual(weeks[0].start.getTime(), new Date(2026, 7, 31).getTime(), "first week shown should be 11 weeks earlier");
    for (let i = 1; i < weeks.length; i++) {
      assert.ok(weeks[i].start > weeks[i - 1].start, "weeks should be oldest first");
    }
  });

  test("AC-4.2 weeks start on Monday at midnight, even across a daylight saving change", () => {
    // The 12 weeks before Nov 18, 2026 include the Nov 1 clock change (in Canada)
    for (const week of weeks) {
      assert.strictEqual(week.start.getDay(), 1, week.start + " is not a Monday");
      assert.strictEqual(week.start.getHours(), 0, week.start + " is not at midnight");
    }
  });

  test("AC-4.2 an application counts in the week it was submitted", () => {
    const count = (start) => weeks.find(w => w.start.getTime() === start.getTime()).count;
    assert.strictEqual(count(new Date(2026, 10, 16)), 2, "this week: A, B");
    assert.strictEqual(count(new Date(2026, 10, 9)), 3, "last week: C, D, E");
    assert.strictEqual(count(new Date(2026, 9, 19)), 1, "week of Oct 19: F");
    assert.strictEqual(count(new Date(2026, 9, 5)), 1, "week of Oct 5: G");
  });

  test("AC-4.2 Sunday night and Monday morning fall in different weeks", () => {
    const edge = [
      app("Sun", new Date(2026, 10, 15, 23, 59).toISOString(), "Applied"),
      app("Mon", new Date(2026, 10, 16, 0, 1).toISOString(), "Applied")
    ];
    const result = Analytics.weeklyCounts(edge, NOW, 12);
    assert.strictEqual(result[10].count, 1, "Sunday belongs to last week");
    assert.strictEqual(result[11].count, 1, "Monday belongs to this week");
  });

  test("AC-4.3 applications older than 12 weeks or in the future aren't counted", () => {
    const tooOld = app("Old", day(2026, 8, 1), "Applied");
    const future = app("Future", day(2026, 12, 25), "Applied");
    const total = Analytics.weeklyCounts([tooOld, future], NOW, 12).reduce((sum, w) => sum + w.count, 0);
    assert.strictEqual(total, 0);
  });

  test("AC-4.4 the weekly counts add up to the applications in those 12 weeks", () => {
    const total = weeks.reduce((sum, w) => sum + w.count, 0);
    assert.strictEqual(total, 7, "all applications except H (July)");
  });

  test("AC-4.5 weeks with no applications are shown with a count of 0", () => {
    const empty = weeks.filter(w => w.count === 0).length;
    assert.strictEqual(empty, 8);
    assert.strictEqual(Analytics.weeklyCounts([], NOW, 12).every(w => w.count === 0), true);
  });

  test("AC-4.6 the chart can be viewed as a table", () => {
    const page = activityPage();
    assert.ok(page.includes('id="week-chart"'), "activity.html needs the weekly chart");
    assert.ok(page.includes('id="week-table"'), "activity.html needs the table view");
    assert.ok(page.includes('id="table-toggle"'), "activity.html needs the View as table button");
    assert.ok(page.includes("Analytics.weeklyCounts(apps, new Date(), 12)"), "the chart should use analytics.js");
  });
});


// ---------- US-5: ACTIVITY METRICS ----------

describe("US-5 See my job-search activity metrics", () => {
  const stats = Analytics.summary(APPS, NOW);

  test("AC-5.1 Applications sent is the total number of applications", () => {
    assert.strictEqual(stats.total, 8);
  });

  test("AC-5.2 This week counts since Monday and compares with last week", () => {
    assert.strictEqual(stats.thisWeek, 2);
    assert.strictEqual(stats.lastWeek, 3);
    assert.strictEqual(stats.weekChange, -1);
  });

  test("AC-5.3 Response rate counts applications where the employer replied", () => {
    // Replied: C (Interview), D (Rejected), F (Offered), G (Rejected) = 4 of 8
    assert.strictEqual(stats.responded, 4);
    assert.strictEqual(stats.responseRate, 50);
  });

  test("AC-5.3 a reply in the history counts even if the status changed later", () => {
    const backToReview = app("R", day(2026, 11, 1), "Under Review", [["Interview", day(2026, 11, 3)]]);
    assert.strictEqual(Analytics.hasResponse(backToReview), true);
  });

  test("AC-5.4 Average response time is the average days to the first reply", () => {
    // C: 4 days, D: 2 days, F: 6 days (first reply = Interview), G: 8 days -> 5
    assert.strictEqual(stats.avgResponseDays, 5);
  });

  test("AC-5.4 there's no average response time when no one has replied", () => {
    assert.strictEqual(Analytics.summary([APPS[0], APPS[1]], NOW).avgResponseDays, null);
  });

  test("AC-5.5 Pending counts applications still waiting for a reply", () => {
    assert.strictEqual(stats.pending, 4);
  });

  test("AC-5.6 Interviews include applications later offered or rejected after an interview", () => {
    // C (Interview), F (Offered after interview), G (Rejected after interview); not D (rejected directly)
    assert.strictEqual(stats.interviews, 3);
    assert.strictEqual(stats.interviewRate, 38);
  });

  test("AC-5.7 Offers counts applications with an offer", () => {
    assert.strictEqual(stats.offers, 1);
  });

  test("AC-5.8 with no applications every number is 0, never NaN", () => {
    const empty = Analytics.summary([], NOW);
    for (const [name, value] of Object.entries(empty)) {
      if (name === "avgResponseDays") assert.strictEqual(value, null);
      else assert.strictEqual(value, 0, name + " should be 0");
    }
    assert.deepStrictEqual(Analytics.summary(undefined, NOW).total, 0);
  });

  test("AC-5.1 the Activity page shows all the metrics from analytics.js", () => {
    const page = activityPage();
    assert.ok(page.includes("Analytics.summary(apps, new Date())"));
    for (const label of ["Applications sent", "This week", "Response rate", "Pending", "Interviews", "Offers"]) {
      assert.ok(page.includes('"' + label + '"'), "missing the " + label + " tile");
    }
  });
});


// ---------- US-6: UNFINISHED APPLICATIONS ----------

describe("US-6 Pick up unfinished applications from the dashboard", () => {
  const drafts = {
    "P-1": { postingId: "P-1", title: "Old draft", savedAt: day(2026, 11, 1) },
    "P-2": { postingId: "P-2", title: "New draft", savedAt: day(2026, 11, 17) },
    "P-3": { postingId: "P-3", title: "Already sent", savedAt: day(2026, 11, 10) }
  };

  test("AC-6.1 unfinished applications are listed newest saved first", () => {
    const titles = Analytics.unfinishedDrafts(drafts, []).map(d => d.title);
    assert.deepStrictEqual(titles, ["New draft", "Already sent", "Old draft"]);
  });

  test("AC-6.2 a draft disappears once that job's application is submitted", () => {
    const titles = Analytics.unfinishedDrafts(drafts, ["P-3"]).map(d => d.title);
    assert.deepStrictEqual(titles, ["New draft", "Old draft"]);
    assert.deepStrictEqual(Analytics.unfinishedDrafts({}, ["P-3"]), []);
    assert.deepStrictEqual(Analytics.unfinishedDrafts(undefined, undefined), []);
  });

  test("AC-6.2 the Activity page counts unfinished applications with the same rule", () => {
    // Otherwise "2 unfinished" could show on Activity while My applications lists only 1
    assert.ok(activityPage().includes("Analytics.unfinishedDrafts(loadDrafts(), appliedIds)"),
      "activity.html should leave out drafts for jobs already submitted");
    assert.ok(historyPage().includes("Analytics.unfinishedDrafts(drafts, appliedIds)"),
      "applications.html (My applications) should leave out drafts for jobs already submitted");
  });

  test("AC-6.3 each unfinished application has Continue and Discard", () => {
    const page = historyPage();
    assert.ok(page.includes('id="drafts-list"'), "applications.html (My applications) needs the Unfinished section");
    assert.ok(page.includes('"Continue"'), "drafts need a Continue button");
    assert.ok(page.includes('"Discard"'), "drafts need a Discard button");
    assert.ok(page.includes('"&apply=1"'), "Continue should open the job with the form open");
  });

  test("AC-6.4 the job page and the dashboard use the same storage name", () => {
    assert.ok(jobPage().includes('id="save-draft-btn"'), "jobdetail.html is missing Save for later");
    assert.ok(jobPage().includes('"cc_drafts_"'), "jobdetail.html should save drafts under cc_drafts_");
    assert.ok(seekerJs().includes('"cc_drafts_"'), "the dashboard should read drafts from cc_drafts_");
  });
});


// ---------- US-7: EMPTY AND ERROR MESSAGES ----------

describe("US-7 Clear messages when there's nothing to show", () => {
  test("AC-7.1 with no applications the Activity page explains what will appear", () => {
    assert.ok(activityPage().includes("Once you apply to jobs, your activity shows up here."));
    assert.ok(activityPage().includes('id="activity-empty"'));
  });

  test("AC-7.2 when not logged in the pages ask the seeker to log in", () => {
    // "Log in to see your ..." with "Log in" as a link back to this page (signInMessage in seeker.js)
    assert.ok(historyPage().includes('signInMessage("to see your applications.")'));
    assert.ok(activityPage().includes('signInMessage("to see your activity.")'));
    assert.ok(seekerJs().includes("function signInUrl()"), "the link should bring the seeker back after signing in");
  });

  test("AC-7.3 when the server can't be reached the pages say so", () => {
    assert.ok(historyPage().includes("Couldn't load your applications."));
    assert.ok(activityPage().includes("Couldn't load your activity."));
  });
});


// ---------- US-8: GETTING TO THE DASHBOARD ----------

describe("US-8 Get to the dashboard from anywhere", () => {
  test("AC-8.1 My applications and Activity are their own pages and load the seeker's applications", () => {
    for (const name of ["applications.html", "activity.html"]) {
      assert.ok(fs.existsSync(SEEKER_PAGES[name]), name + " is missing");
    }
    assert.ok(activityPage().includes("fetchApplications()"), "activity.html should load the applications");
    assert.ok(activityPage().includes('id="week-chart"'), "activity.html is missing the weekly chart");
  });

  test("AC-8.1 every seeker page links to all three pages and highlights its own", () => {
    for (const [name, pagePath] of Object.entries(SEEKER_PAGES)) {
      const html = fs.readFileSync(pagePath, "utf8");
      // Where each sidebar link really goes, whether it's written "/frontend/..." or "activity.html"
      const tabs = [...html.matchAll(/<a class="cc-tab" href="([^"]+)"( aria-current="page")?>/g)]
        .map(match => ({ target: resolveLink(pagePath, match[1]), current: Boolean(match[2]) }));

      for (const [targetName, targetPath] of Object.entries(SEEKER_PAGES)) {
        assert.ok(tabs.some(tab => tab.target === targetPath), name + " has no link to " + targetName);
      }
      const current = tabs.filter(tab => tab.current);
      assert.ok(current.length === 1 && current[0].target === pagePath,
        name + " should mark its own link (and only that one) as the current page");
    }
  });

  test("AC-8.2 links on the seeker pages point to files that exist", () => {
    const pages = {
      ...SEEKER_PAGES,
      "jobdetail.html": path.join(REPO_ROOT, "frontend", "pages", "seeker", "jobdetail.html"),
      "login.html": path.join(REPO_ROOT, "frontend", "pages", "auth", "login.html"),
      "profile-management.html": path.join(REPO_ROOT, "frontend", "pages", "auth", "profile-management.html")
    };
    const broken = [];
    for (const [name, pagePath] of Object.entries(pages)) {
      if (!fs.existsSync(pagePath)) { broken.push(name + " (page not found)"); continue; }
      const html = fs.readFileSync(pagePath, "utf8");
      // href="..." and src="..." in the HTML, only links to our own files
      for (const match of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
        const link = match[1];
        if (/^(https?:|mailto:|tel:|#|\/\/|data:|javascript:)/.test(link) || link.includes("${")) continue;
        if (!fs.existsSync(resolveLink(pagePath, link))) broken.push(name + " → " + link);
      }
    }
    assert.deepStrictEqual(broken, [], "Broken links:\n" + broken.join("\n"));
  });

  test("AC-8.3 both dashboard pages load the shared sign-in code and analytics.js", () => {
    for (const [name, page] of [["applications.html (My applications)", historyPage()], ["activity.html", activityPage()], ["seekerhomepage.html", readFrontend("pages", "seeker", "seekerhomepage.html")]]) {
      assert.ok(page.includes('<script src="/backend/seeker.js"></script>'), name + " should load seeker.js");
      assert.ok(page.includes('<script src="/frontend/js/analytics.js"></script>'), name + " should load analytics.js");
      assert.ok(page.indexOf("seeker.js") < page.indexOf("analytics.js") &&
                page.indexOf("analytics.js") < page.lastIndexOf("<script>"),
        name + " should load seeker.js, then analytics.js, then its own code");
    }
    assert.ok(seekerJs().includes('localStorage.getItem("user")'), "should work with Stay signed in");
    assert.ok(seekerJs().includes('sessionStorage.getItem("currentUser")'), "should work with a normal login");
  });
});


// ---------- US-9: HIDE JOBS ALREADY APPLIED TO ----------

describe("US-9 Don't show jobs I already applied to", () => {
  const postings = [
    { _id: "db1", postingId: "A-1", title: "Web Developer" },
    { _id: "db2", postingId: "A-2", title: "IT Support" },
    { _id: "db3", postingId: "A-3", title: "Data Analyst" },
    { _id: "db4", postingId: "A-4", title: "QA Tester" }
  ];
  const homePage = () => readFrontend("pages", "seeker", "seekerhomepage.html");

  test("AC-9.1 jobs with a submitted application are left out", () => {
    const mine = [{ job: { postingId: "A-2" } }, { job: { postingId: "A-4" } }];
    const titles = Analytics.notYetApplied(postings, mine).map(job => job.title);
    assert.deepStrictEqual(titles, ["Web Developer", "Data Analyst"]);
  });

  test("AC-9.1 the Jobs page hides them using analytics.js", () => {
    const page = homePage();
    assert.ok(page.includes('<script src="/frontend/js/analytics.js"></script>'), "seekerhomepage.html should load analytics.js");
    assert.ok(page.includes("Analytics.notYetApplied(data.postings, myApplications)"),
      "seekerhomepage.html should leave out jobs already applied to");
  });

  test("AC-9.2 a job matches by posting ID, database ID or jobId", () => {
    const byDatabaseId = [{ job: { _id: "db1" } }];
    const byJobId = [{ jobId: "db3" }];
    const byPlainId = [{ job: "A-4" }];
    assert.deepStrictEqual(Analytics.notYetApplied(postings, byDatabaseId).map(j => j.postingId), ["A-2", "A-3", "A-4"]);
    assert.deepStrictEqual(Analytics.notYetApplied(postings, byJobId).map(j => j.postingId), ["A-1", "A-2", "A-4"]);
    assert.deepStrictEqual(Analytics.notYetApplied(postings, byPlainId).map(j => j.postingId), ["A-1", "A-2", "A-3"]);
  });

  test("AC-9.3 unfinished applications don't hide the job", () => {
    // Drafts live in the browser, not in the applications list, so only submitted ones count.
    // The Jobs page reads drafts only to tag the card "Unfinished application".
    const page = homePage();
    assert.ok(page.includes("allJobs = Analytics.notYetApplied(data.postings, myApplications)"),
      "only submitted applications should hide jobs");
    const filtering = page.slice(page.indexOf("function filterShownJobs"), page.indexOf("async function loadMyApplications"));
    assert.ok(!filtering.includes("myDrafts"), "drafts shouldn't be used to hide jobs");
    assert.strictEqual(Analytics.notYetApplied(postings, []).length, 4);
  });

  test("AC-9.4 the results line says how many are hidden and links to My applications", () => {
    const page = homePage();
    assert.ok(page.includes("jobs you applied to are hidden"), "should explain hidden jobs");
    assert.ok(page.includes('link.href = "/frontend/pages/auth/jobs/applications.html"'), "should link to My applications");
  });

  test("AC-9.5 nothing is hidden when the applications can't be loaded or nobody is logged in", () => {
    assert.strictEqual(Analytics.notYetApplied(postings, undefined).length, 4);
    assert.strictEqual(Analytics.notYetApplied(postings, null).length, 4);
    assert.strictEqual(Analytics.notYetApplied(postings, [{}, { job: null }]).length, 4);
    const page = homePage();
    const loader = page.slice(page.indexOf("async function loadMyApplications"), page.indexOf("async function loadJobs"));
    assert.ok(loader.includes("return [];"), "loadMyApplications should fall back to an empty list");
    assert.ok(loader.includes("catch"), "loadMyApplications should not stop the job list from loading");
  });

  test("AC-9.6 the remaining jobs keep their order and the original list is unchanged", () => {
    const before = postings.map(j => j.postingId);
    const remaining = Analytics.notYetApplied(postings, [{ job: { postingId: "A-1" } }]).map(j => j.postingId);
    assert.deepStrictEqual(remaining, ["A-2", "A-3", "A-4"]);
    assert.deepStrictEqual(postings.map(j => j.postingId), before);
    assert.deepStrictEqual(Analytics.notYetApplied(undefined, []), []);
  });
});


// ---------- US-10: UNDO AN APPLICATION ----------

describe("US-10 Undo an application", () => {
  const server = () => read("backend", "server.js");
  // Just the DELETE /applications/:id route
  const undoRoute = () => {
    const code = server();
    const start = code.indexOf('app.delete("/applications/:id"');
    return code.slice(start, code.indexOf("});", code.indexOf("deleteOne", start)));
  };

  // An application as the server sends it (with its database _id, which undo needs)
  const sent = (id, status) => app(id, day(2026, 10, 1), status, [], { _id: "db-app-" + id });

  test("AC-10.1 pending applications can be undone", () => {
    assert.strictEqual(Analytics.canUndo(sent("A", "Applied")), true);
    assert.strictEqual(Analytics.canUndo(sent("B", "Under Review")), true);
    assert.strictEqual(Analytics.canUndo(sent("C", undefined)), true, "no status counts as Applied");
    const page = historyPage();
    assert.ok(page.includes('"Undo application"'), "My applications is missing the Undo application button");
    assert.ok(page.includes("Analytics.canUndo(app)"), "the button should only show when Analytics.canUndo allows it");
  });

  test("AC-10.2 applications the employer replied to can't be undone (page and server agree)", () => {
    for (const status of ["Interview", "Offered", "Rejected"]) {
      assert.strictEqual(Analytics.canUndo(sent("X", status)), false, status + " should not be undoable");
    }
    assert.strictEqual(Analytics.canUndo(null), false);
    assert.strictEqual(Analytics.canUndo({ status: "Applied" }), false, "can't undo without the application's _id");
    // The server's list must be the same as the page's, or the button would show and then fail
    const match = server().match(/const UNDO_ALLOWED = (\[[^\]]*\])/);
    assert.ok(match, "server.js is missing UNDO_ALLOWED");
    assert.deepStrictEqual(JSON.parse(match[1]), Analytics.PENDING);
    assert.ok(undoRoute().includes("status(409)"), "the server should answer 409 when the employer already replied");
  });

  test("AC-10.3 the seeker confirms before undoing", () => {
    const page = historyPage();
    const fn = page.slice(page.indexOf("async function undoApplication"), page.indexOf("function showUndoNotice"));
    assert.ok(fn.includes("confirm("), "undoApplication should ask for confirmation");
    assert.ok(fn.indexOf("confirm(") < fn.indexOf("fetch("), "confirmation must come before the request");
  });

  test("AC-10.4 undo sends DELETE with the seeker's ID and the server checks ownership", () => {
    const page = historyPage();
    assert.ok(page.includes('API_BASE + "/applications/" + encodeURIComponent(app._id)'), "should call /applications/:id");
    assert.ok(page.includes('method: "DELETE"'), "should use DELETE");
    assert.ok(page.includes("userId: user.id || user._id"), "should send the logged-in seeker's ID");
    const route = undoRoute();
    assert.ok(route, "server.js is missing DELETE /applications/:id");
    assert.ok(route.includes("status(401)"), "should refuse when not logged in");
    assert.ok(route.includes("String(application.applicant) !== userId") && route.includes("status(403)"),
      "should refuse to undo someone else's application");
    assert.ok(route.includes("status(404)"), "should answer 404 for an unknown application");
  });

  test("AC-10.5 the application is deleted so the job can be applied to again", () => {
    // Application has a unique index on { job, applicant }: anything but a real delete would block re-applying
    assert.ok(undoRoute().includes("Application.deleteOne"), "undo should delete the application");
    assert.ok(/index\(\{\s*job:\s*1,\s*applicant:\s*1\s*\},\s*\{\s*unique:\s*true/.test(read("backend", "models", "Application.js")),
      "expected the one-application-per-job rule in models/Application.js");
  });

  test("AC-10.6 the list reloads and a message links back to Current job postings", () => {
    const page = historyPage();
    assert.ok(page.includes('id="undo-notice"'), "My applications is missing the undo message");
    assert.ok(page.includes("applicationsRequest = null"), "should forget the cached list so it reloads");
    assert.ok(page.includes("await loadApplications()"), "should reload the list after undoing");
    const notice = page.slice(page.indexOf("function showUndoNotice"));
    assert.ok(notice.includes("/frontend/pages/seeker/seekerhomepage.html"), "the message should link to Current job postings");
    assert.ok(fs.existsSync(path.join(REPO_ROOT, "frontend", "pages", "seeker", "seekerhomepage.html")));
  });

  test("AC-10.7 the job is back in Current job postings once the application is gone", () => {
    const jobs = [{ postingId: "P-A" }, { postingId: "P-B" }];
    const apps = [sent("A", "Applied"), app("B", day(2026, 10, 2), "Applied")];
    assert.deepStrictEqual(Analytics.notYetApplied(jobs, apps), []);
    const afterUndo = apps.filter(a => a.applicationId !== "A");
    assert.deepStrictEqual(Analytics.notYetApplied(jobs, afterUndo).map(j => j.postingId), ["P-A"]);
  });
});


// ---------- US-11: INTERVIEWS ----------

describe("US-11 See my interviews", () => {
  const invited = (id, applied, invitedOn, note, extra) =>
    app(id, applied, "Interview", [["Applied", applied], ["Interview", invitedOn, note]], extra);

  test("AC-11.1 the Interviews section lists every application at the interview stage, above the others", () => {
    const list = Analytics.interviews([
      app("A", day(2026, 10, 1), "Applied"),
      invited("B", day(2026, 10, 2), day(2026, 10, 5)),
      app("C", day(2026, 10, 3), "Offered", [["Interview", day(2026, 10, 6)]]),
      invited("D", day(2026, 10, 4), day(2026, 10, 7))
    ]);
    assert.deepStrictEqual(list.map(a => a.applicationId).sort(), ["B", "D"]);
    assert.deepStrictEqual(Analytics.interviews(undefined), []);
    const page = historyPage();
    assert.ok(page.includes('id="interviews-section"'), "My applications is missing the Interviews section");
    assert.ok(page.indexOf('id="interviews-section"') < page.indexOf('id="apps-list"'), "Interviews should come before the other applications");
    assert.ok(page.includes("renderInterviews(data.applications)"), "the section should be filled from the applications list");
  });

  test("AC-11.2 each interview shows date & time, format, location and contact", () => {
    const view = Analytics.interviewView(invited("A", day(2026, 10, 1), day(2026, 10, 3)));
    assert.deepStrictEqual(view.rows.map(([label]) => label), ["Date & time", "Format", "Location", "Contact"]);
    assert.ok(historyPage().includes("view.rows.forEach"), "the interview card should list the rows from interviewView");
  });

  test("AC-11.3 missing details are placeholders", () => {
    const info = Analytics.interviewDetails(invited("A", day(2026, 10, 1), day(2026, 10, 3)));
    assert.strictEqual(info.placeholder, true);
    assert.strictEqual(info.date, null);
    for (const field of ["format", "location", "contact"]) assert.strictEqual(info[field], "To be confirmed");
    assert.ok(historyPage().includes('"Placeholder"'), "placeholder cards should be tagged");
  });

  test("AC-11.4 real interview details replace the placeholders", () => {
    const info = Analytics.interviewDetails(invited("A", day(2026, 10, 1), day(2026, 10, 3), null, {
      interview: { date: day(2026, 10, 20, 14), format: "Video call", location: "Teams", contact: "hr@example.com" }
    }));
    assert.strictEqual(info.placeholder, false);
    assert.strictEqual(info.date.getTime(), new Date(day(2026, 10, 20, 14)).getTime());
    assert.deepStrictEqual([info.format, info.location, info.contact], ["Video call", "Teams", "hr@example.com"]);
    // Only some details sent: the rest are still placeholders
    const partial = Analytics.interviewDetails(invited("B", day(2026, 10, 1), day(2026, 10, 3), null, { interview: { format: "Phone" } }));
    assert.strictEqual(partial.placeholder, true);
    assert.strictEqual(partial.format, "Phone");
    assert.strictEqual(partial.location, "To be confirmed");
  });

  test("AC-11.5 dated interviews first (soonest first), then most recently invited", () => {
    const list = Analytics.interviews([
      invited("old", day(2026, 9, 1), day(2026, 9, 10)),
      invited("later", day(2026, 9, 2), day(2026, 9, 11), null, { interview: { date: day(2026, 10, 25) } }),
      invited("recent", day(2026, 9, 3), day(2026, 10, 1)),
      invited("sooner", day(2026, 9, 4), day(2026, 9, 12), null, { interview: { date: day(2026, 10, 20) } })
    ]);
    assert.deepStrictEqual(list.map(a => a.applicationId), ["sooner", "later", "recent", "old"]);
  });

  test("AC-11.6 the employer's note is shown and each interview links to its application and job", () => {
    const info = Analytics.interviewDetails(invited("A", day(2026, 10, 1), day(2026, 10, 3), "Bring your portfolio"));
    assert.strictEqual(info.note, "Bring your portfolio");
    assert.strictEqual(info.invitedOn.getTime(), new Date(day(2026, 10, 3)).getTime());
    const page = historyPage();
    assert.ok(page.includes('card.id = "app-" + app._id'), "application cards need an id to jump to");
    assert.ok(page.includes('see.href = "#app-" + app._id'), "interviews should link to their full application");
    assert.ok(page.includes("\"Employer's note: \""), "the employer's note should be shown");
  });

  test("AC-11.7 with no interviews the section explains what will show up", () => {
    assert.ok(historyPage().includes('"No interviews yet"'), "missing the empty placeholder");
  });

  test("AC-11.8 when the employer only sent a note, the note is shown as the interview details", () => {
    const noteOnly = Analytics.interviewView(invited("A", day(2026, 10, 1), day(2026, 10, 3), "Video interview Monday at 10:00 on Teams"));
    assert.strictEqual(noteOnly.mode, "note");
    assert.deepStrictEqual(noteOnly.rows, [], "no \"To be confirmed\" rows next to the note");
    assert.strictEqual(noteOnly.note, "Video interview Monday at 10:00 on Teams");
    assert.strictEqual(noteOnly.showPlaceholderTag, false);

    // Nothing at all yet: the four placeholder rows and the tag
    const nothing = Analytics.interviewView(invited("B", day(2026, 10, 1), day(2026, 10, 3)));
    assert.strictEqual(nothing.mode, "placeholder");
    assert.deepStrictEqual(nothing.rows.map(([label]) => label), ["Date & time", "Format", "Location", "Contact"]);
    assert.ok(nothing.rows.every(([, value]) => value === "To be confirmed"));
    assert.strictEqual(nothing.showPlaceholderTag, true);

    // Real details: only the known rows, and the note stays as the employer's note
    const real = Analytics.interviewView(invited("C", day(2026, 10, 1), day(2026, 10, 3), "Bring your portfolio",
      { interview: { format: "Video call", contact: "hr@example.com" } }));
    assert.strictEqual(real.mode, "details");
    assert.deepStrictEqual(real.rows, [["Format", "Video call"], ["Contact", "hr@example.com"]]);
    assert.strictEqual(real.note, "Bring your portfolio");

    const page = historyPage();
    assert.ok(page.includes("Analytics.interviewView(app)"), "the interview card should use interviewView");
    assert.ok(page.includes('"Interview details from the employer"'), "the note should be labelled as the interview details");
  });

  test("set-status.js (stand-in for the recruiter side) uses the real statuses and history", () => {
    const script = read("backend", "scripts", "set-status.js");
    assert.ok(script.includes("Application.STATUSES.includes(status)"), "should only accept real statuses");
    assert.ok(script.includes("app.setStatus(status, note)"), "should keep the status history like the PATCH route");
    assert.ok(script.includes("process.env.MONGODB_URI"), "should use the same database as server.js");
  });
});



// ---------- USABILITY: MY APPLICATIONS AND ACTIVITY ----------

describe("My applications is easy to scan", () => {
  const list = [
    app("A", day(2026, 11, 1), "Applied"), app("B", day(2026, 11, 2), "Under Review"),
    app("C", day(2026, 11, 3), "Interview"), app("D", day(2026, 11, 4), "Rejected"),
    app("E", day(2026, 11, 5), undefined)
  ];

  test("what was sent is folded under 'Show what I sent'", () => {
    const page = historyPage();
    assert.ok(page.includes('el("details", null, "app-sent")'), "answers and cover letter should be in a fold-out");
    assert.ok(page.includes('"Show what I sent"') && page.includes('"Hide what I sent"'));
    assert.ok(page.includes("sent.appendChild(makeFullApplication(app))"));
  });

  test("the status filter groups Applied and Under Review as Pending", () => {
    assert.deepStrictEqual(Analytics.STATUS_FILTERS.map(f => f.label), ["All", "Pending", "Interview", "Offered", "Rejected"]);
    assert.deepStrictEqual(Analytics.filterByStatus(list, "pending").map(a => a.applicationId), ["A", "B", "E"],
      "no status counts as Applied, so it's pending");
    assert.deepStrictEqual(Analytics.filterByStatus(list, "rejected").map(a => a.applicationId), ["D"]);
  });

  test("All (or an unknown filter) keeps every application, without changing the list", () => {
    assert.strictEqual(Analytics.filterByStatus(list, "all").length, 5);
    assert.strictEqual(Analytics.filterByStatus(list, "nope").length, 5);
    assert.notStrictEqual(Analytics.filterByStatus(list, "all"), list);
    assert.deepStrictEqual(Analytics.filterByStatus(undefined, "pending"), []);
  });

  test("each chip shows its count", () => {
    assert.deepStrictEqual(Analytics.statusFilterCounts(list), { all: 5, pending: 3, interview: 1, offered: 0, rejected: 1 });
  });

  test("the page shows the chips, hides empty ones and goes back to All when a filter runs out", () => {
    const page = historyPage();
    assert.ok(page.includes('id="app-filters"'), "missing the filter chips");
    assert.ok(page.includes('.filter(f => f.key === "all" || counts[f.key])'), "chips with no applications should be left out");
    assert.ok(page.includes('if (statusFilter !== "all" && !counts[statusFilter]) statusFilter = "all";'));
    assert.ok(page.includes('chip.setAttribute("aria-pressed"'), "the chosen chip should be announced as pressed");
  });

  test("'See application' on an interview clears the filter first, so the card is there to jump to", () => {
    const page = historyPage();
    const jump = page.slice(page.indexOf('const see = el("a", "See application"'));
    assert.ok(jump.slice(0, 600).includes('statusFilter = "all"'));
  });
});

describe("Activity reads at a glance", () => {
  test("each status bar uses that status's colour", () => {
    const css = read("frontend", "css", "seeker.css");
    for (const status of ["Applied", "Under Review", "Interview", "Offered", "Rejected"]) {
      const rule = new RegExp('\\.status-row\\[data-status="' + status + '"\\]\\s+\\.status-fill\\s*\\{\\s*background:');
      assert.ok(rule.test(css), "no colour for " + status);
    }
  });

  test("a slower week is shown as last week's number, not a minus sign", () => {
    const page = activityPage();
    assert.ok(page.includes('stats.lastWeek + " last week"'));
    assert.ok(!page.includes('"−"'), "no minus sign in the week comparison");
  });
});
