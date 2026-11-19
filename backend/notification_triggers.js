// Notification triggers (Sprint 3, feature #3: Notifications and Reminders)
// Creates notifications when something happens in the app.
// None of these functions ever throw: a notification problem must never
// break the real action (applying to a job, changing a status, ...).

const { notifySafely, NOTIFICATION_TYPES } = require("./notifications");
const JobPosting = require("./models/job_posting");

// Pages a notification opens when clicked
const LINKS = {
  seekerApplications: "/frontend/pages/auth/jobs/applications.html",
  recruiterPostings: "/frontend/pages/recruiter/my-postings.html",
};

const DAY = 24 * 60 * 60 * 1000;

// "2026-11-20" (deadlines are saved as dates, without a time)
const formatDate = (date) => new Date(date).toISOString().slice(0, 10);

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
      return await notifySafely({
        userId: application.applicant,
        type: NOTIFICATION_TYPES.INTERVIEW_INVITE,
        title: "Interview invitation",
        message: `Good news! You're invited to interview for ${jobName}.${extra}`,
        link: LINKS.seekerApplications,
      });
    }

    return await notifySafely({
      userId: application.applicant,
      type: NOTIFICATION_TYPES.APPLICATION_UPDATE,
      title: "Application update",
      message: `Your application for ${jobName} is now "${application.status}".${extra}`,
      link: LINKS.seekerApplications,
    });
  } catch (err) {
    console.error("[notifications] onStatusChange failed:", err.message);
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

// Runs the deadline check once now, then every 6 hours while the server is up.
function startReminderSchedule(everyMs = 6 * 60 * 60 * 1000) {
  sendDeadlineReminders();
  const timer = setInterval(sendDeadlineReminders, everyMs);
  timer.unref(); // don't keep Node running just for this timer
  return timer;
}

module.exports = { onNewApplication, onStatusChange, sendDeadlineReminders, startReminderSchedule };