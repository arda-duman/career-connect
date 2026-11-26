// Career Connect: application analytics and history.
//
// All the numbers on the My applications and Activity pages are worked out here,
// from the applications list the server sends (GET /applications/user/:id).
// Nothing here touches the page or the server, so the same code runs:
//   - in the browser:  <script src="/frontend/js/analytics.js"></script>  ->  window.Analytics
//   - in the CI tests: require("../../frontend/js/analytics.js")
//
// Every function that depends on "today" takes `now` as a parameter,
// so the tests can use a fixed date and always get the same answer.

(function (root) {
    const DAY = 24 * 60 * 60 * 1000;

    // The statuses an application can have, in the order they're shown
    // (same list as STATUSES in backend/models/Application.js)
    const STATUS_ORDER = ["Applied", "Under Review", "Interview", "Offered", "Rejected"];

    // Still waiting for the employer
    const PENDING = ["Applied", "Under Review"];

    // The employer got back to you (interview, offer or rejection)
    const RESPONDED = ["Interview", "Offered", "Rejected"];

    // An application with no status counts as just applied (the model's default)
    function statusOf(app) {
        return app.status || "Applied";
    }

    function appliedOn(app) {
        return new Date(app.createdAt || app.submittedAt);
    }

    // ---------- HISTORY ----------

    // Status changes oldest first, so the last one is the latest
    function sortedHistory(app) {
        return (app.statusHistory || [])
            .slice()
            .sort((a, b) => new Date(a.changedAt) - new Date(b.changedAt));
    }

    function latestChange(app) {
        const history = sortedHistory(app);
        return history.length ? history[history.length - 1] : null;
    }

    // Can the seeker undo this application? Only while the employer hasn't replied
    // (same rule as UNDO_ALLOWED in backend/server.js: Applied or Under Review)
    function canUndo(app) {
        return Boolean(app && app._id) && PENDING.includes(statusOf(app));
    }

    // Applications newest first (the most recent one at the top of the page)
    function sortNewestFirst(apps) {
        return (apps || []).slice().sort((a, b) => appliedOn(b) - appliedOn(a));
    }

    // Unfinished applications ("Save for later") to list, newest first.
    // drafts = { "<postingId>": { savedAt, ... } }. Drafts for jobs already submitted
    // are left out (appliedIds = posting IDs of submitted applications).
    function unfinishedDrafts(drafts, appliedIds) {
        const applied = new Set(appliedIds || []);
        return Object.values(drafts || {})
            .filter(draft => draft && !applied.has(draft.postingId))
            .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
    }

    // ---------- JOBS ALREADY APPLIED TO ----------

    // Every ID that points to a job the seeker applied to. An application can
    // name its job by posting ID (job.postingId), database ID (job._id) or jobId.
    function appliedJobIds(apps) {
        const ids = new Set();
        (apps || []).forEach(app => {
            const job = app && app.job;
            [job && job.postingId, job && job._id, app && app.jobId,
             typeof job === "string" ? job : null]
                .filter(Boolean)
                .forEach(id => ids.add(String(id)));
        });
        return ids;
    }

    // The job postings the seeker hasn't applied to yet (keeps the original order)
    function notYetApplied(jobs, apps) {
        const applied = appliedJobIds(apps);
        return (jobs || []).filter(job =>
            !(job.postingId && applied.has(String(job.postingId))) &&
            !(job._id && applied.has(String(job._id))));
    }

    // ---------- INTERVIEWS ----------

    // What isn't known yet shows as this (placeholders until the recruiter side sends details)
    const TO_BE_CONFIRMED = "To be confirmed";

    // Applications at the interview stage. Ones with an interview date come first
    // (soonest first), then the rest, most recently moved to Interview first.
    function interviews(apps) {
        const movedOn = app => {
            const change = sortedHistory(app).filter(c => c.status === "Interview").pop();
            return change ? new Date(change.changedAt).getTime() : appliedOn(app).getTime();
        };
        const dateOf = app => app.interview && app.interview.date ? new Date(app.interview.date).getTime() : null;
        return (apps || [])
            .filter(app => app && statusOf(app) === "Interview")
            .sort((a, b) => {
                const da = dateOf(a), db = dateOf(b);
                if (da != null && db != null) return da - db;
                if (da != null) return -1;
                if (db != null) return 1;
                return movedOn(b) - movedOn(a);
            });
    }

    // The interview details to show. The recruiter side doesn't send them yet, so every
    // missing field is a placeholder. When an application has
    // interview: { date, format, location, contact }, those are used instead.
    function interviewDetails(app) {
        const info = (app && app.interview) || {};
        const change = app ? sortedHistory(app).filter(c => c.status === "Interview").pop() : null;
        const fields = ["date", "format", "location", "contact"];
        return {
            date: info.date ? new Date(info.date) : null,
            format: info.format || TO_BE_CONFIRMED,
            location: info.location || TO_BE_CONFIRMED,
            contact: info.contact || TO_BE_CONFIRMED,
            note: change && change.note ? change.note : null,
            invitedOn: change ? new Date(change.changedAt) : null,
            placeholder: fields.some(field => !info[field])
        };
    }

    // What the interview card shows (see interviewDetails above):
    //   "details"     - the employer sent some details: only those rows are shown,
    //                   plus the employer's note if there is one
    //   "note"        - only a note (what the recruiter page sends today): the note is
    //                   shown as the interview details, with no "To be confirmed" rows
    //   "placeholder" - nothing yet: the four rows say "To be confirmed"
    function interviewView(app) {
        const info = interviewDetails(app);
        const rows = [
            ["Date & time", info.date || TO_BE_CONFIRMED],
            ["Format", info.format],
            ["Location", info.location],
            ["Contact", info.contact]
        ];
        const known = rows.filter(([, value]) => value !== TO_BE_CONFIRMED);

        let mode = "placeholder";
        if (known.length) mode = "details";
        else if (info.note) mode = "note";

        return {
            mode,
            rows: mode === "details" ? known : mode === "placeholder" ? rows : [],
            note: info.note,
            invitedOn: info.invitedOn,
            showPlaceholderTag: mode === "placeholder"
        };
    }

    // ---------- FILTERING MY APPLICATIONS BY STATUS ----------

    // The chips above My applications, in order. "Pending" groups Applied + Under Review.
    const STATUS_FILTERS = [
        { key: "all", label: "All" },
        { key: "pending", label: "Pending", statuses: PENDING },
        { key: "interview", label: "Interview", statuses: ["Interview"] },
        { key: "offered", label: "Offered", statuses: ["Offered"] },
        { key: "rejected", label: "Rejected", statuses: ["Rejected"] }
    ];

    // The applications that belong under one chip ("all", or an unknown key, keeps everything)
    function filterByStatus(apps, key) {
        const filter = STATUS_FILTERS.find(f => f.key === key);
        const list = apps || [];
        if (!filter || !filter.statuses) return list.slice();
        return list.filter(app => app && filter.statuses.includes(statusOf(app)));
    }

    // { all: 8, pending: 3, interview: 1, ... } for the counts on the chips
    function statusFilterCounts(apps) {
        const counts = {};
        STATUS_FILTERS.forEach(f => { counts[f.key] = filterByStatus(apps, f.key).length; });
        return counts;
    }

    // ---------- JOB CARDS (Current job postings) ----------

    const NEW_FOR_DAYS = 2;       // "New" badge only for postings this recent
    const CLOSING_SOON_DAYS = 7;  // deadlines this close are highlighted

    function isNewPosting(createdAt, now) {
        if (!createdAt) return false;
        const age = ((now || new Date()) - new Date(createdAt)) / DAY;
        return age >= 0 && age < NEW_FOR_DAYS;
    }

    // How to show a deadline: { text, soon } or null when there's no deadline.
    // Deadlines are saved as a calendar date (midnight UTC), so the deadline's day is
    // read in UTC (like the rest of the page) and compared with today's local date.
    // Counts whole days, so "Closes today" means it's the last day to apply.
    function deadlineInfo(deadline, now) {
        if (!deadline) return null;
        const end = new Date(deadline);
        if (isNaN(end)) return null;
        const today = new Date(now || new Date());
        const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
        const todayDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
        const days = Math.round((endDay - todayDay) / DAY);
        const dateText = end.toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

        if (days < 0) return { text: "Applications closed", soon: false, closed: true };
        if (days === 0) return { text: "Closes today", soon: true };
        if (days === 1) return { text: "Closes tomorrow", soon: true };
        if (days <= CLOSING_SOON_DAYS) return { text: "Closes in " + days + " days", soon: true };
        return { text: "Apply by " + dateText, soon: false };
    }

    // ---------- SEARCH AND LOCATION FILTER (Current job postings) ----------

    // Lower case without accents, so "Montréal" and "montreal" match
    function plainText(text) {
        return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }

    // The city part of a location, as a key: "Montréal, QC" -> "montreal"
    function cityKey(location) {
        return plainText(String(location || "").split(",")[0]).replace(/[^a-z0-9]/g, "");
    }

    // The Location filter's options: one per city, the way most postings write it,
    // with how many open jobs are there, A to Z. [{ key, label, count }]
    function locationOptions(jobs) {
        const byCity = {};
        (jobs || []).forEach(job => {
            const key = cityKey(job && job.location);
            if (!key) return;
            const city = byCity[key] || (byCity[key] = { key, count: 0, spellings: {} });
            const label = String(job.location).trim();
            city.count++;
            city.spellings[label] = (city.spellings[label] || 0) + 1;
        });
        return Object.values(byCity)
            .map(city => ({
                key: city.key,
                label: Object.keys(city.spellings).sort((a, b) => city.spellings[b] - city.spellings[a])[0],
                count: city.count
            }))
            .sort((a, b) => a.label.localeCompare(b.label, "en-CA"));
    }

    // Every word typed appears somewhere in the posting (title, company, location,
    // posting ID, job type, workplace, description or requirements), accents ignored
    function matchesKeywords(job, searchText) {
        const words = plainText(searchText).split(/\s+/).filter(Boolean);
        if (!words.length) return true;
        const jobText = plainText([
            job.title, job.company, job.location, job.postingId,
            job.employmentType, job.workplace, job.description, job.requirements
        ].filter(Boolean).join(" "));
        return words.every(word => jobText.includes(word));
    }

    // ---------- STATUS BREAKDOWN ----------

    // [{ status, count, percent }] in STATUS_ORDER, then any unknown statuses.
    // Statuses with no applications are left out. Percents are whole numbers.
    function statusBreakdown(apps) {
        const list = apps || [];
        const counts = {};
        list.forEach(app => {
            const status = statusOf(app);
            counts[status] = (counts[status] || 0) + 1;
        });

        const known = STATUS_ORDER.filter(status => counts[status]);
        const other = Object.keys(counts).filter(status => !STATUS_ORDER.includes(status));

        return known.concat(other).map(status => ({
            status,
            count: counts[status],
            percent: Math.round((counts[status] / list.length) * 100)
        }));
    }

    // ---------- ACTIVITY OVER TIME ----------

    // Monday 00:00 (local time) of the week a date is in
    function startOfWeek(date) {
        const d = new Date(date);
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
        return d;
    }

    // [{ start, count }] for the last `weeks` weeks, oldest first, ending with this week.
    // Applications older than that, or dated in the future, aren't counted.
    function weeklyCounts(apps, now, weeks) {
        const total = weeks || 12;
        const current = startOfWeek(now || new Date());
        const result = [];

        for (let i = total - 1; i >= 0; i--) {
            // Go back i weeks, then snap to Monday 00:00 (daylight saving can shift an hour)
            const roughly = new Date(current.getTime() - i * 7 * DAY + 12 * 60 * 60 * 1000);
            result.push({ start: startOfWeek(roughly), count: 0 });
        }

        (apps || []).forEach(app => {
            const week = startOfWeek(appliedOn(app)).getTime();
            const slot = result.find(w => w.start.getTime() === week);
            if (slot) slot.count++;
        });
        return result;
    }

    // When the employer first got back to you, or null if they haven't yet
    function firstResponse(app) {
        const change = sortedHistory(app).find(c => RESPONDED.includes(c.status));
        return change ? new Date(change.changedAt) : null;
    }

    function hasResponse(app) {
        return RESPONDED.includes(statusOf(app)) ||
            sortedHistory(app).some(c => RESPONDED.includes(c.status));
    }

    function reachedInterview(app) {
        return statusOf(app) === "Interview" || statusOf(app) === "Offered" ||
            sortedHistory(app).some(c => c.status === "Interview");
    }

    // The headline numbers on the Activity page
    function summary(apps, now) {
        const list = apps || [];
        const today = now || new Date();

        const thisWeekStart = startOfWeek(today);
        const lastWeekStart = startOfWeek(new Date(thisWeekStart.getTime() - 3 * DAY));
        const thisWeek = list.filter(a => appliedOn(a) >= thisWeekStart && appliedOn(a) <= today).length;
        const lastWeek = list.filter(a => appliedOn(a) >= lastWeekStart && appliedOn(a) < thisWeekStart).length;

        const responded = list.filter(hasResponse);
        const waits = responded
            .map(a => {
                const reply = firstResponse(a);
                return reply ? (reply - appliedOn(a)) / DAY : null;
            })
            .filter(days => days != null && days >= 0);

        const interviewCount = list.filter(reachedInterview).length;

        return {
            total: list.length,
            thisWeek,
            lastWeek,
            weekChange: thisWeek - lastWeek,
            pending: list.filter(a => PENDING.includes(statusOf(a))).length,
            responded: responded.length,
            responseRate: list.length ? Math.round((responded.length / list.length) * 100) : 0,
            avgResponseDays: waits.length ? Math.round(waits.reduce((s, d) => s + d, 0) / waits.length) : null,
            interviews: interviewCount,
            interviewRate: list.length ? Math.round((interviewCount / list.length) * 100) : 0,
            offers: list.filter(a => statusOf(a) === "Offered").length,
            rejected: list.filter(a => statusOf(a) === "Rejected").length
        };
    }

    const Analytics = {
        TO_BE_CONFIRMED, interviews, interviewDetails, interviewView,
        STATUS_FILTERS, filterByStatus, statusFilterCounts,
        NEW_FOR_DAYS, CLOSING_SOON_DAYS, isNewPosting, deadlineInfo,
        plainText, cityKey, locationOptions, matchesKeywords,
        DAY, STATUS_ORDER, PENDING, RESPONDED,
        statusOf, appliedOn, sortedHistory, latestChange, sortNewestFirst, unfinishedDrafts, canUndo,
        appliedJobIds, notYetApplied,
        statusBreakdown, startOfWeek, weeklyCounts, firstResponse, hasResponse,
        reachedInterview, summary
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = Analytics;      // Node (CI tests)
    } else {
        root.Analytics = Analytics;      // browser
    }
})(typeof window !== "undefined" ? window : globalThis);
