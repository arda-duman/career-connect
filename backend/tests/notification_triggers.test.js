// Tests for the notification triggers (Sprint 3, feature #3).
// They don't connect to MongoDB: the database calls are replaced with fakes.
// Run them from the backend folder with:  node --test

const { test, mock, afterEach } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const Notification = require("../models/Notification");
const JobPosting = require("../models/job_posting");
const Application = require("../models/Application");
const {
  onNewApplication,
  onStatusChange,
  onInterviewDetailsChange,
  sendDeadlineReminders,
  sendInterviewReminders,
} = require("../notification_triggers");

const RECRUITER = "64b000000000000000000001";
const SEEKER = "64b000000000000000000002";
const JOB_ID = "64b000000000000000000003";

// Replaces Notification.create and returns the list of notifications "saved"
function fakeCreate() {
  const saved = [];
  mock.method(Notification, "create", async (doc) => {
    saved.push(doc);
    return doc;
  });
  return saved;
}

// Hide the expected error logs from the test output
mock.method(console, "error", () => {});

afterEach(() => {
  mock.restoreAll();
  mock.method(console, "error", () => {});
});

// ---------- NEW APPLICATION ----------

test("a new application notifies the recruiter who owns the posting", async () => {
  const saved = fakeCreate();
  const job = { _id: JOB_ID, title: "Junior Web Developer", createdBy: RECRUITER };
  const application = { applicationId: "APP-00042" };
  const applicant = { first_name: "Sam", last_name: "Lee" };

  await onNewApplication(job, application, applicant);

  assert.strictEqual(saved.length, 1);
  assert.strictEqual(String(saved[0].userId), RECRUITER);
  assert.strictEqual(saved[0].type, "NEW_APPLICATION");
  assert.match(saved[0].message, /Sam Lee applied to Junior Web Developer \(APP-00042\)/);
});

test("a posting without an owner sends no notification", async () => {
  const saved = fakeCreate();
  const result = await onNewApplication({ title: "Old posting" }, { applicationId: "APP-1" }, null);
  assert.strictEqual(result, null);
  assert.strictEqual(saved.length, 0);
});

test("a database error never breaks the application", async () => {
  mock.method(Notification, "create", async () => {
    throw new Error("database down");
  });
  const job = { title: "Dev", createdBy: RECRUITER };
  const result = await onNewApplication(job, { applicationId: "APP-1" }, null);
  assert.strictEqual(result, null); // no exception thrown
});

// ---------- STATUS CHANGES ----------

function fakeJob() {
  mock.method(JobPosting, "findById", async () => ({ title: "Junior Web Developer", company: "Acme" }));
}

test("a status change notifies the candidate", async () => {
  const saved = fakeCreate();
  fakeJob();
  const application = { applicant: SEEKER, job: JOB_ID, status: "Under Review" };

  await onStatusChange(application, "Applied");

  assert.strictEqual(saved.length, 1);
  assert.strictEqual(String(saved[0].userId), SEEKER);
  assert.strictEqual(saved[0].type, "APPLICATION_UPDATE");
  assert.match(saved[0].message, /Junior Web Developer at Acme is now "Under Review"/);
});

test("moving to Interview sends an interview invitation with the recruiter's note", async () => {
  const saved = fakeCreate();
  fakeJob();
  const application = { applicant: SEEKER, job: JOB_ID, status: "Interview" };

  await onStatusChange(application, "Under Review", "Tuesday at 10am on Zoom");

  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].type, "INTERVIEW_INVITE");
  assert.match(saved[0].message, /interview for Junior Web Developer at Acme/);
  assert.match(saved[0].message, /Tuesday at 10am on Zoom/);
});

test("no notification when the status did not change", async () => {
  const saved = fakeCreate();
  fakeJob();
  const result = await onStatusChange({ applicant: SEEKER, job: JOB_ID, status: "Applied" }, "Applied");
  assert.strictEqual(result, null);
  assert.strictEqual(saved.length, 0);
});

test("a failed job lookup never breaks the status update", async () => {
  fakeCreate();
  mock.method(JobPosting, "findById", async () => {
    throw new Error("database down");
  });
  const result = await onStatusChange({ applicant: SEEKER, job: JOB_ID, status: "Rejected" }, "Applied");
  assert.strictEqual(result, null);
});

// ---------- DEADLINE REMINDERS ----------

test("postings closing within 2 days remind their recruiter", async () => {
  const saved = fakeCreate();
  const now = new Date("2026-11-18T12:00:00Z");
  let filter;
  mock.method(JobPosting, "find", async (f) => {
    filter = f;
    return [{ _id: JOB_ID, title: "Junior Web Developer", deadline: new Date("2026-11-19"), createdBy: RECRUITER }];
  });

  const sent = await sendDeadlineReminders(now);

  assert.strictEqual(sent, 1);
  assert.strictEqual(saved[0].type, "DEADLINE_REMINDER");
  assert.strictEqual(String(saved[0].userId), RECRUITER);
  assert.strictEqual(saved[0].dedupeKey, `deadline:${JOB_ID}`);
  assert.match(saved[0].message, /after 2026-11-19/);

  // Only published postings, from today to 2 days from now
  assert.strictEqual(filter.status, "published");
  assert.strictEqual(filter.deadline.$lte.toISOString(), "2026-11-20T12:00:00.000Z");
  assert.strictEqual(filter.deadline.$gt.toISOString(), "2026-11-17T12:00:00.000Z");
});

test("a reminder that was already sent is not counted again", async () => {
  // The unique dedupeKey index makes MongoDB refuse the duplicate (error 11000)
  mock.method(Notification, "create", async () => {
    const err = new Error("duplicate key");
    err.code = 11000;
    throw err;
  });
  mock.method(JobPosting, "find", async () => [
    { _id: JOB_ID, title: "Dev", deadline: new Date("2026-11-19"), createdBy: RECRUITER },
  ]);

  const sent = await sendDeadlineReminders(new Date("2026-11-18T12:00:00Z"));
  assert.strictEqual(sent, 0);
});

// ---------- INTERVIEWS ----------

// Monday, December 7, 2026 at 10:00 in Montreal (15:00 UTC)
const INTERVIEW = {
  date: new Date("2026-12-07T15:00:00Z"),
  format: "Video call",
  location: "Zoom link sent by email",
  contact: "Sam, sam@acme.com",
};

test("the interview invitation includes the date, format, location and contact", async () => {
  const saved = fakeCreate();
  fakeJob();
  const application = { applicant: SEEKER, job: JOB_ID, status: "Interview", interview: INTERVIEW };

  await onStatusChange(application, "Under Review");

  assert.strictEqual(saved[0].type, "INTERVIEW_INVITE");
  assert.match(saved[0].message, /When: Mon, Dec 7, 10:00 AM \(Montreal time\)/);
  assert.match(saved[0].message, /Format: Video call/);
  assert.match(saved[0].message, /Where: Zoom link sent by email/);
  assert.match(saved[0].message, /Contact: Sam, sam@acme.com/);
});

test("an invitation without details still works", async () => {
  const saved = fakeCreate();
  fakeJob();

  await onStatusChange({ applicant: SEEKER, job: JOB_ID, status: "Interview" }, "Applied");

  assert.strictEqual(saved.length, 1);
  assert.doesNotMatch(saved[0].message, /When:/);
});

test("a very long recruiter note is cut so the notification can still be saved", async () => {
  const saved = fakeCreate();
  fakeJob();

  await onStatusChange({ applicant: SEEKER, job: JOB_ID, status: "Interview" }, "Applied", "x".repeat(600));

  assert.ok(saved[0].message.length <= 500);
  assert.ok(saved[0].message.endsWith("..."));
});

test("changing only the interview details tells the candidate", async () => {
  const saved = fakeCreate();
  fakeJob();
  const application = { applicant: SEEKER, job: JOB_ID, status: "Interview", interview: INTERVIEW };

  await onInterviewDetailsChange(application);

  assert.strictEqual(saved.length, 1);
  assert.strictEqual(String(saved[0].userId), SEEKER);
  assert.strictEqual(saved[0].type, "INTERVIEW_INVITE");
  assert.strictEqual(saved[0].title, "Interview details updated");
  assert.match(saved[0].message, /When: Mon, Dec 7, 10:00 AM/);
});

test("no details update is sent when the application isn't at the Interview stage", async () => {
  const saved = fakeCreate();
  fakeJob();

  const result = await onInterviewDetailsChange({ applicant: SEEKER, job: JOB_ID, status: "Offered", interview: INTERVIEW });

  assert.strictEqual(result, null);
  assert.strictEqual(saved.length, 0);
});

test("candidates are reminded of interviews in the next 24 hours, once per date", async () => {
  const saved = fakeCreate();
  fakeJob();
  const now = new Date("2026-12-06T18:00:00Z");
  let filter;
  mock.method(Application, "find", async (f) => {
    filter = f;
    return [{ _id: "app1", applicant: SEEKER, job: JOB_ID, interview: INTERVIEW }];
  });

  const sent = await sendInterviewReminders(now);

  assert.strictEqual(sent, 1);
  assert.strictEqual(saved[0].type, "DEADLINE_REMINDER");
  assert.strictEqual(String(saved[0].userId), SEEKER);
  assert.match(saved[0].message, /interview for Junior Web Developer at Acme/);
  assert.strictEqual(saved[0].dedupeKey, "interview:app1:2026-12-07T15:00:00.000Z");

  // Only interviews from now to 24 hours from now
  assert.strictEqual(filter.status, "Interview");
  assert.strictEqual(filter["interview.date"].$gt.toISOString(), "2026-12-06T18:00:00.000Z");
  assert.strictEqual(filter["interview.date"].$lte.toISOString(), "2026-12-07T18:00:00.000Z");
});

test("a database error never breaks the interview reminders", async () => {
  mock.method(Application, "find", async () => {
    throw new Error("database down");
  });
  assert.strictEqual(await sendInterviewReminders(new Date()), 0);
});


// ---------- CONNECTED IN server.js ----------

test("server.js and job_postings.js call the triggers", () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const server = read("server.js");
  assert.match(server, /require\("\.\/notification_triggers"\)/);
  assert.match(server, /await onNewApplication\(job, application, user\)/);
  assert.match(server, /startReminderSchedule\(\)/);

  // Recruiters change statuses from the applicants page (PATCH /job-postings/:id/applications/:applicationId)
  const postings = read("job_postings.js");
  assert.match(postings, /require\("\.\/notification_triggers"\)/);
  assert.match(postings, /const previousStatus = application\.status;/);
  assert.match(postings, /onStatusChange\(application, previousStatus, note\)/);
  assert.match(postings, /if \(!statusChanged && detailsChanged\) onInterviewDetailsChange\(application\)/);  
});
