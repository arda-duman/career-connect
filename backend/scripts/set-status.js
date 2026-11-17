// Stand-in for the recruiter dashboard (not built yet): change an application's status
// from the terminal, so the seeker pages can be tried with Interview, Offered, etc.
//
// Run from the backend folder:
//   node scripts/set-status.js                                   -> lists the latest applications
//   node scripts/set-status.js APP-00004 Interview               -> moves APP-00004 to Interview
//   node scripts/set-status.js APP-00004 Interview "Bring your portfolio"   -> with a note
//
// It uses the same database as server.js (MONGODB_URI in backend/.env) and the same
// setStatus() as PATCH /applications/:id/status, so the status history is kept.
// Delete this file once the recruiter side can change statuses.

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const Application = require("../models/Application");
require("../models/job_posting"); // registers the JobPosting model, for the job titles

async function main() {
    const [applicationId, status, note] = process.argv.slice(2);

    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing from backend/.env");
    await mongoose.connect(process.env.MONGODB_URI, { dbName: "career_connect_dev" });

    // No arguments: show what can be changed
    if (!applicationId) {
        const latest = await Application.find().sort({ createdAt: -1 }).limit(15).populate("job", "title company");
        console.log("Latest applications:\n");
        latest.forEach(app => console.log(
            "  " + (app.applicationId || app._id) + "  " + app.status.padEnd(13) +
            (app.job ? app.job.title + " (" + app.job.company + ")" : "job removed")));
        console.log("\nUsage: node scripts/set-status.js <APP-00001> <" + Application.STATUSES.join(" | ") + "> [note]");
        return;
    }

    if (!Application.STATUSES.includes(status)) {
        throw new Error("Status must be one of: " + Application.STATUSES.join(", ") + ' (use quotes for "Under Review")');
    }

    const app = await Application.findOne({ applicationId });
    if (!app) throw new Error(applicationId + " was not found. Run without arguments to see the list.");

    if (app.status === status) {
        console.log(applicationId + " is already " + status + ".");
        return;
    }
    const before = app.status;
    app.setStatus(status, note);
    await app.save();
    console.log(applicationId + ": " + before + " -> " + status + (note ? ' ("' + note + '")' : ""));
}

main()
    .catch(error => { console.error(error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
