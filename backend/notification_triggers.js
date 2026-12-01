// Notification triggers (Sprint 3, feature #3: Notifications and Reminders)
// Creates notifications when something happens in the app.
// None of these functions ever throw: a notification problem must never
// break the real action (applying to a job, changing a status, ...).

const { notifySafely, NOTIFICATION_TYPES } = require("./notifications");
const JobPosting = require("./models/job_posting");
const Application = require("./models/Application");

// Pages a notification opens when clicked
const LINKS = {
  seekerApplications: "/frontend/pages/seeker/applications.html",
  recruiterPostings: "/frontend/pages/recruiter/my-postings.html",
};

const DAY = 24 * 60 * 60 * 1000;

// "2026-11-20" (deadlines are saved as dates, without a time)
const formatDate = (date) => new Date(date).toISOString().slice(0, 10);


// "Mon, Dec 7, 10:00 AM" in Montreal time, whatever time zone the server is in
const formatInterviewDate = (date) =>
  new Date(date).toLocaleString("en-US", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// The interview details the recruiter filled in, as one line:
// "When: Mon, Dec 7, 10:00 AM (Montreal time). Format: Video call. Contact: ..."
// Returns "" when there are no details yet. Every field is optional.
function interviewDetails(interview) {
  if (!interview) return "";
  const parts = [];
  if (interview.date) parts.push(`When: ${formatInterviewDate(interview.date)} (Montreal time).`);
  if (interview.format) parts.push(`Format: ${interview.format}.`);
  if (interview.location) parts.push(`Where: ${interview.location}.`);
  if (interview.contact) parts.push(`Contact: ${interview.contact}.`);
  return parts.join(" ");
}

// Notification messages can be 500 characters at most (Notification model).
// A long recruiter note would make the save fail, so cut it short instead.
const clip = (text, max = 500) => (text.length > max ? text.slice(0, max - 3) + "..." : text);

// 1. A candidate applied -> tell the recruiter who owns the posting.
async function onNewApplication(job, application, applicant) {
  try {
    if (!job || !job.createdBy) return null; // old postings have no owner saved
    const name = applicant ? `${applicant.first_name} ${applicant.last_name}` : "Someone";
    return await notifySafely({
      userId: job.createdBy,
      type: NOTIFICATION_TYPES.NEW_APPLICATION,
      title: "New application",
      message: `${name} applied to ${job.title} (${application.applicationId}).`,
      link: LINKS.recruiterPostings,
    });
  } catch (err) {
    console.error("[notifications] onNewApplication failed:", err.message);
    return null;
  }
}

// 2 + 3. A recruiter changed an application's status -> tell the candidate.
// Moving to "Interview" sends an interview invitation instead of a plain update.
async function onStatusChange(application, previousStatus, note) {
  try {
    if (!application || application.status === previousStatus) return null;

    const job = await JobPosting.findById(application.job, "title company");
    const jobName = job ? `${job.title} at ${job.company}` : "a job";
    const extra = note && String(note).trim() ? ` Note from the recruiter: ${String(note).trim()}` : "";

    if (application.status === "Interview") {
            const details = interviewDetails(application.interview);
      return await notifySafely({
        userId: application.applicant,
        type: NOTIFICATION_TYPES.INTERVIEW_INVITE,
        title: "Interview invitation",
        message: clip(`Good news! You're invited to interview for ${jobName}.${details ? " " + details : ""}${extra}`),
        link: LINKS.seekerApplications,
      });
    }

    return await notifySafely({
      userId: application.applicant,
      type: NOTIFICATION_TYPES.APPLICATION_UPDATE,
      title: "Application update",
      message: clip(`Your application for ${jobName} is now "${application.status}".${extra}`),
      link: LINKS.seekerApplications,
    });
  } catch (err) {
    console.error("[notifications] onStatusChange failed:", err.message);
    return null;
  }
}

// 3b. The recruiter changed the interview details (new date, new place...) without
// changing the status -> tell the candidate what the details are now.
async function onInterviewDetailsChange(application) {
  try {
    if (!application || application.status !== "Interview") return null;
    const details = interviewDetails(application.interview);
    if (!details) return null;

    const job = await JobPosting.findById(application.job, "title company");
    const jobName = job ? `${job.title} at ${job.company}` : "a job";

    return await notifySafely({
      userId: application.applicant,
      type: NOTIFICATION_TYPES.INTERVIEW_INVITE,
      title: "Interview details updated",
      message: clip(`The details of your interview for ${jobName} changed. ${details}`),
      link: LINKS.seekerApplications,
    });
  } catch (err) {
    console.error("[notifications] onInterviewDetailsChange failed:", err.message);
    return null;
  }
}
// 4. Remind recruiters when one of their published postings closes within 2 days.
// Safe to run as often as we like: the dedupeKey makes sure each posting
// only gets one reminder.
async function sendDeadlineReminders(now = new Date()) {
  try {
    const nowMs = new Date(now).getTime();
    const jobs = await JobPosting.find(
      {
        status: "published",
        createdBy: { $exists: true, $ne: null },
        // Applications stay open through the whole deadline day,
        // so a deadline of "today" still counts.
        deadline: { $gt: new Date(nowMs - DAY), $lte: new Date(nowMs + 2 * DAY) },
      },
      "title deadline createdBy"
    );

    let sent = 0;
    for (const job of jobs) {
      const created = await notifySafely({
        userId: job.createdBy,
        type: NOTIFICATION_TYPES.DEADLINE_REMINDER,
        title: "Posting closing soon",
        message: `Your posting "${job.title}" stops accepting applications after ${formatDate(job.deadline)}.`,
        link: LINKS.recruiterPostings,
        dedupeKey: `deadline:${job._id}`,
      });
      if (created) sent++;
    }
    return sent;
  } catch (err) {
    console.error("[notifications] sendDeadlineReminders failed:", err.message);
    return 0;
  }
}

// 5. Remind candidates the day before their interview (within the next 24 hours).
// The dedupeKey includes the date, so a rescheduled interview gets a new reminder
// but the same interview is never reminded twice.
async function sendInterviewReminders(now = new Date()) {
  try {
    const nowMs = new Date(now).getTime();
    const applications = await Application.find(
      {
        status: "Interview",
        "interview.date": { $gt: new Date(nowMs), $lte: new Date(nowMs + DAY) },
      },
      "applicant job interview"
    );

    let sent = 0;
    for (const application of applications) {
      const job = await JobPosting.findById(application.job, "title company");
      const jobName = job ? `${job.title} at ${job.company}` : "a job";
      const created = await notifySafely({
        userId: application.applicant,
        type: NOTIFICATION_TYPES.DEADLINE_REMINDER,
        title: "Interview coming up",
        message: clip(`Reminder: your interview for ${jobName} is soon. ${interviewDetails(application.interview)}`),
        link: LINKS.seekerApplications,
        dedupeKey: `interview:${application._id}:${new Date(application.interview.date).toISOString()}`,
      });
      if (created) sent++;
    }
    return sent;
  } catch (err) {
    console.error("[notifications] sendInterviewReminders failed:", err.message);
    return 0;
  }
}

// Every reminder check, one after the other
async function runReminders() {
  await sendDeadlineReminders();
  await sendInterviewReminders();
}

// Runs the reminder checks once now, then every 6 hours while the server is up.
// Interviews are reminded up to 24 hours ahead, so checking every 6 hours never misses one.
function startReminderSchedule(everyMs = 6 * 60 * 60 * 1000) {
  runReminders();
  const timer = setInterval(runReminders, everyMs);
  timer.unref(); // don't keep Node running just for this timer
  return timer;
}

module.exports = {
  onNewApplication,
  onStatusChange,
  onInterviewDetailsChange,
  sendDeadlineReminders,
  sendInterviewReminders,
  startReminderSchedule,
};