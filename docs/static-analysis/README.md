# Static analysis: job seeker and recruiter sides

**Tool:** [ESLint](https://eslint.org/) 9.39.5, with `eslint-plugin-html` so it also checks the `<script>` code inside the pages.
**Configuration:** [`eslint.config.js`](../../eslint.config.js) at the root of the repository.
**Owner:** Iphigénie Prud'homme (job seeker side, then recruiter side)

Rules (the same for both sides): ESLint's recommended set (undefined names, unused code, unreachable code,
empty blocks, ...) plus `eqeqeq` (use `===`), `no-var`, `prefer-const`, `no-shadow`, `no-throw-literal` and `curly`.

## How to run it

```
cd backend
npm install
npm run lint             # both sides (this is what CI runs)
npm run lint:seeker      # job seeker side only
npm run lint:recruiter   # recruiter side only
```

The CI pipeline runs `npm run lint` on every push and pull request (step *Static analysis (ESLint)*),
so a pull request with a lint error shows a red check.

---

## Job seeker side

### What is checked

| Files | What they are |
|---|---|
| `frontend/js/seeker.js`, `analytics.js`, `favorites.js` | Shared seeker code and calculations |
| `frontend/pages/seeker/*.html` | Current job postings, job page, My applications, Activity |
| `backend/tests/dashboard.test.js`, `favorites.test.js`, `job_postings.test.js` | Seeker tests |

### Results

| Report | Problems |
|---|---|
| [Before fixes](eslint-seeker-before.txt) | 6 (4 errors, 2 warnings) |
| [After fixes](eslint-seeker-after.txt) | 0 |

### What was fixed

| File | Problem | Fix |
|---|---|---|
| `frontend/js/analytics.js` | `no-shadow`: a local `interviews` count hid the `interviews()` function | Renamed it `interviewCount` |
| `frontend/js/seeker.js` (2 places) | `no-empty`: errors from browser storage were silently swallowed | Kept the safe behaviour, with a comment saying why it's ignored |
| `frontend/pages/seeker/activity.html` | `no-unused-vars`: `startOfWeek` was never used | Removed it |
| `frontend/pages/seeker/jobdetail.html` | `prefer-const`: `savedProfile` is never reassigned | `let` → `const` |
| `frontend/pages/seeker/jobdetail.html` | `no-empty`: same storage case as `seeker.js` | Comment added |

### Commit with the fixes

[`76dfaea` – Fix ESLint issues + organized seeker side](https://github.com/arda-duman/career-connect/commit/76dfaea2a15f91b8f667f0f684ce5f69545ef834)
(branch `final_seeker_side`, November 26, 2026)

---

## Recruiter side

### What is checked

| Files | What they are |
|---|---|
| `frontend/pages/recruiter/*.html` | My postings, Applicants, Create / edit a job posting |
| `frontend/js/recruiter-layout.js` | Header and profile card of the recruiter pages |
| `backend/job_postings.js` | Recruiter routes: postings, applicants, status changes |
| `backend/tests/recruiter-dashboard.test.js` | Recruiter tests |

The notification code called from `job_postings.js` (`notification_triggers.js`) belongs to the notifications
feature and isn't part of this check. ESLint found no problems in the lines of `job_postings.js` that call it.

### Results

| Report | Problems |
|---|---|
| [Before fixes](eslint-recruiter-before.txt) | 1 (0 errors, 1 warning) |
| [After fixes](eslint-recruiter-after.txt) | 0 |

### What was fixed

| File | Problem | Fix |
|---|---|---|
| `frontend/pages/recruiter/applicants.html` | `no-shadow`: the `list` parameter of `addFact()` hid the page's list of applicants (`list`), so a later change could easily use the wrong one | Renamed the parameter `factList` |

### Commit with the fixes

[`8d30fc5` – Fix ESLint issue on recruiter side](https://github.com/arda-duman/career-connect/commit/8d30fc5c5f7199b8ec014d0232d124c055020218)
(branch `final-recruiter-side`, November 26, 2026)
