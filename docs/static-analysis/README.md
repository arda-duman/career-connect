# Static analysis: job seeker side

**Tool:** [ESLint](https://eslint.org/) 9.39.5, with `eslint-plugin-html` so it also checks the `<script>` code inside the pages.
**Configuration:** [`eslint.config.js`](../../eslint.config.js) at the root of the repository.
**Owner:** Iphigénie Prud'homme (job seeker side)

## What is checked

| Files | What they are |
|---|---|
| `frontend/js/seeker.js`, `analytics.js`, `favorites.js` | Shared seeker code and calculations |
| `frontend/pages/seeker/*.html` | Current job postings, job page, My applications, Activity |
| `backend/tests/dashboard.test.js`, `favorites.test.js`, `job_postings.test.js` | Seeker tests |

Rules: ESLint's recommended set (undefined names, unused code, unreachable code, empty blocks, ...) plus
`eqeqeq` (use `===`), `no-var`, `prefer-const`, `no-shadow`, `no-throw-literal` and `curly`.

## How to run it

```
cd backend
npm install
npm run lint
```

The CI pipeline runs the same command on every push and pull request (step *Static analysis (ESLint)*),
so a pull request with a lint error shows a red check.

## Results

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
