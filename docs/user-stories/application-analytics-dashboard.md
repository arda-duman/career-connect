# Application Analytics and History Dashboard: User Stories

**Feature:** Job seekers get a dashboard showing their application history, a breakdown of application status (pending, interview, rejected, etc.), and job-search activity metrics such as applications submitted over time.

**Pages**

| Page | What it shows |
|---|---|
| `frontend/pages/auth/jobs/applications.html` | My applications: application history, unfinished and submitted |
| `frontend/pages/seeker/activity.html` | Activity metrics, applications per week, status breakdown |
| `frontend/pages/seeker/seekerhomepage.html` | Current job postings (hides jobs already applied to, US-9) |
| `frontend/pages/auth/jobs/applications.html` (Interviews section) | Applications at the interview stage, with interview details (US-11) |
| `frontend/js/analytics.js` | Every calculation these pages use (tested directly by CI) |
| `backend/seeker.js` | Shared code for the seeker pages (sign-in, applications request, drafts) |

**Data source:** `GET /applications/user/:id`. Undoing an application (US-10) uses `DELETE /applications/:id`.

**Statuses** (from `backend/models/Application.js`): `Applied`, `Under Review`, `Interview`, `Offered`, `Rejected`.
*Pending* means the employer hasn't replied yet: `Applied` or `Under Review`.

**Tests:** `backend/tests/dashboard.test.js`. Each test name starts with the acceptance criterion it checks (for example `AC-3.2`). The CI pipeline runs them on every push and pull request.

---

## US-1: View my application history

**As a** job seeker,
**I want** to see every application I've submitted in one place,
**so that** I can keep track of where I've applied and what I sent.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-1.1 | The history lists the seeker's applications loaded from `GET /applications/user/:id`. |
| AC-1.2 | Applications are shown newest first (most recently applied at the top). |
| AC-1.3 | Each application shows the job title, company, date applied and current status. |
| AC-1.4 | Each application shows the full application that was sent: answers to the employer's questions and the cover letter (or "No cover letter was sent"). |
| AC-1.5 | Each application links to its job posting (`/frontend/pages/seeker/jobdetail.html?id=<postingId>`). |
| AC-1.6 | An application without a status counts as `Applied` (the model's default). |

**Priority:** High · **Estimate:** 3 points

---

## US-2: Follow the status of each application

**As a** job seeker,
**I want** to see how each application's status has changed over time,
**so that** I know what happened and what the latest update is.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-2.1 | Status changes are shown in date order, oldest first, even if the server sends them out of order. |
| AC-2.2 | The latest update (status, date, and note if any) is shown on the application. |
| AC-2.3 | An application with no status changes shows no latest update and doesn't break the page. |
| AC-2.4 | Each status has its own colour on the badge and the card's edge (Under Review, Interview, Offered, Rejected, Unfinished). |

**Priority:** High · **Estimate:** 2 points

---

## US-3: See a breakdown of my application statuses

**As a** job seeker,
**I want** to see how many of my applications are pending, at the interview stage, offered or rejected,
**so that** I can tell at a glance how my job search is going.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-3.1 | The breakdown shows a count and a percentage for each status. |
| AC-3.2 | Statuses appear in the same order as the Application model: Applied, Under Review, Interview, Offered, Rejected. |
| AC-3.3 | Statuses with no applications are left out. |
| AC-3.4 | A status the dashboard doesn't know (for example a new one added later) is still shown, after the known ones. |
| AC-3.5 | The counts add up to the total number of applications. |
| AC-3.6 | `Applied` and `Under Review` count as **pending**. |

**Priority:** High · **Estimate:** 2 points

---

## US-4: See applications submitted over time

**As a** job seeker,
**I want** a chart of how many applications I sent each week,
**so that** I can see whether I'm keeping up a steady pace.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-4.1 | The chart shows the last 12 weeks, oldest first, ending with the current week. |
| AC-4.2 | Weeks run Monday to Sunday; an application counts in the week it was submitted. |
| AC-4.3 | Applications older than 12 weeks, or dated in the future, aren't counted in the chart. |
| AC-4.4 | The weekly counts add up to the number of applications in those 12 weeks. |
| AC-4.5 | Weeks with no applications are still shown, with a count of 0. |
| AC-4.6 | The same numbers can be viewed as a table (accessible alternative to the chart). |

**Priority:** Medium · **Estimate:** 3 points

---

## US-5: See my job-search activity metrics

**As a** job seeker,
**I want** summary numbers about my job search,
**so that** I can measure my progress and see how employers are responding.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-5.1 | **Applications sent:** the total number of submitted applications. |
| AC-5.2 | **This week:** applications sent since Monday, compared with last week (for example "+2 vs last week"). |
| AC-5.3 | **Response rate:** the share of applications where the employer replied (Interview, Offered or Rejected, now or at any point), rounded to a whole percent. |
| AC-5.4 | **Average response time:** average days from applying to the employer's first reply; not shown when no one has replied yet. |
| AC-5.5 | **Pending:** the number of applications still waiting for a reply. |
| AC-5.6 | **Interviews:** applications that reached an interview, including ones later offered or rejected after an interview. |
| AC-5.7 | **Offers:** applications with an offer. |
| AC-5.8 | With no applications, every number is 0 (no errors, no "NaN%"). |

**Priority:** High · **Estimate:** 3 points

---

## US-6: Pick up unfinished applications from the dashboard

**As a** job seeker,
**I want** applications I saved for later to appear in my history,
**so that** I can finish and submit them.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-6.1 | Unfinished applications are listed in their own section, newest saved first. |
| AC-6.2 | Once an application for that job is submitted, its unfinished copy is no longer listed. |
| AC-6.3 | Each unfinished application has **Continue** (opens the job with the form filled in) and **Discard**. |
| AC-6.4 | The job page and the dashboard use the same storage name (`cc_drafts_<userId>`), so a saved application always shows up. |

**Priority:** Medium · **Estimate:** 2 points

---

## US-7: Clear messages when there's nothing to show

**As a** job seeker,
**I want** helpful messages when I have no applications or something goes wrong,
**so that** I'm never looking at a blank page.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-7.1 | With no applications, the Activity page says "Once you apply to jobs, your activity shows up here." |
| AC-7.2 | When not logged in, the pages ask the seeker to log in. |
| AC-7.3 | When the server can't be reached, the pages say so instead of staying on "Loading...". |

**Priority:** Medium · **Estimate:** 1 point

---

## US-8: Get to the dashboard from anywhere

**As a** job seeker,
**I want** the dashboard pages linked from every seeker page,
**so that** I can check my applications and activity at any time.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-8.1 | Jobs, My applications and Activity link to each other, and the current page is highlighted. |
| AC-8.2 | All links on the dashboard pages point to files that exist. |
| AC-8.3 | Both dashboard pages work with "Stay signed in" and a normal login. |

**Priority:** Medium · **Estimate:** 1 point

---

## US-9: Don't show jobs I already applied to

**As a** job seeker,
**I want** jobs I've already applied to removed from Current job postings,
**so that** I only see jobs I can still apply to and don't apply twice by mistake.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-9.1 | Current job postings leaves out every job the seeker has submitted an application to. |
| AC-9.2 | A job counts as applied to whether the application names it by posting ID (`job.postingId`), database ID (`job._id`) or `jobId`. |
| AC-9.3 | Unfinished (saved for later) applications don't hide the job, since they haven't been submitted. |
| AC-9.4 | The results line says how many jobs are hidden and links to My applications. |
| AC-9.5 | If the applications can't be loaded, or nobody is logged in, all jobs are shown (nothing is hidden by mistake). |
| AC-9.6 | The other jobs keep their order, and search, filters and the posting ID box still work on what's left. |

**Priority:** Medium · **Estimate:** 1 point

---

## US-10: Undo an application

**As a** job seeker,
**I want** to undo an application I sent by mistake or too early,
**so that** the job goes back to Current job postings and I can apply again.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-10.1 | Each application in My applications has an **Undo application** button while it's pending (`Applied` or `Under Review`). |
| AC-10.2 | Once the employer has replied (`Interview`, `Offered` or `Rejected`) there is no Undo button, and the server refuses to undo it (409). |
| AC-10.3 | The seeker is asked to confirm before the application is undone. |
| AC-10.4 | Undo calls `DELETE /applications/:id` with the seeker's ID; the server only lets seekers undo **their own** applications (401 if not logged in, 403 for someone else's, 404 if it doesn't exist). |
| AC-10.5 | The application is removed for good, so the seeker can apply to the same job again. |
| AC-10.6 | After undoing, My applications reloads, the application is gone, and a message says the job is back in Current job postings, with a link there. |
| AC-10.7 | The job shows up again in Current job postings (it's no longer hidden by US-9). |

**Priority:** Medium · **Estimate:** 2 points

---

## US-11: See my interviews

**As a** job seeker,
**I want** the applications that reached the interview stage shown together at the top of My applications,
**so that** I can quickly see which interviews I have and get ready for them.

**Acceptance criteria**

| ID | Criterion |
|---|---|
| AC-11.1 | My applications has an **Interviews** section above the other applications, listing every application whose status is `Interview`. |
| AC-11.2 | Each interview shows the job, company, date & time, format, location and contact. |
| AC-11.3 | Details the employer hasn't sent yet show "To be confirmed" and the card is tagged **Placeholder** (the recruiter side doesn't send interview details yet). |
| AC-11.4 | When an application has `interview: { date, format, location, contact }`, those real details are shown and the Placeholder tag goes away. |
| AC-11.5 | Interviews with a date come first, soonest first; the others follow, most recently invited first. |
| AC-11.6 | The employer's note from the Interview status change is shown, and each interview links to its full application and its job. |
| AC-11.7 | With no interviews, the section shows a short placeholder message explaining what will appear there. |

**Note:** until the recruiter dashboard exists, `backend/scripts/set-status.js` moves an application to `Interview` (or any status) for testing, using the same status history as `PATCH /applications/:id/status`.

**Priority:** Medium · **Estimate:** 2 points

---

## Definition of done

- All acceptance criteria above have a passing test in `backend/tests/dashboard.test.js` (one test file for this feature; the job postings feature has its own, `job_postings.test.js`).
- The CI pipeline (`.github/workflows/ci.yml`) is green on the pull request.
- The pages were checked in a browser on a computer screen and a phone-sized screen.
