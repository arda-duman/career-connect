# Static analysis: job seeker side, recruiter side and authentication

**Tool:** [ESLint](https://eslint.org/) 9.39.5, with `eslint-plugin-html` so it also checks the `<script>` code inside the pages.
**Configuration:** [`eslint.config.js`](../../eslint.config.js) at the root of the repository.
**Owners:** Iphigénie Prud'homme (job seeker side, then recruiter side), Arda Duman (authentication)

Rules (the same everywhere): ESLint's recommended set (undefined names, unused code, unreachable code,
empty blocks, ...) plus `eqeqeq` (use `===`), `no-var`, `prefer-const`, `no-shadow`, `no-implicit-coercion`,
`no-throw-literal` and `curly`.

## How to run it

```
cd backend
npm install
npm run lint             # everything below (this is what CI runs)
npm run lint:seeker      # job seeker side only
npm run lint:recruiter   # recruiter side only
npm run lint:auth        # authentication only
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

---

## Authentication

### What is checked

| Files | What they are |
|---|---|
| `backend/auth.js` | Sign-in sessions: session cookie, `requireAuth`, `requireRole`, `requireSelf` |
| `backend/passwords.js` | Password hashing with Argon2id |
| `backend/server.js` | Sign-up, sign-in, log out and `/me` routes, plus the protected profile and application routes |
| `frontend/js/auth.js` | Log out and "session over" handling on every signed-in page |
| `frontend/pages/auth/login.html`, `registration.html`, `profile-management.html` | Sign-in, sign-up and profile pages |
| `backend/tests/auth.test.js` | Authentication tests |

### Results

| Report | Problems |
|---|---|
| [Before fixes](eslint-auth-before.txt) | 4 (3 errors, 1 warning) |
| [After fixes](eslint-auth-after.txt) | 0 |

### What was fixed

| File | Problem | Fix |
|---|---|---|
| `backend/server.js` | `no-unused-vars`: `onStatusChange` was imported but never used (status changes are notified from `job_postings.js`) | Removed it from the import, with a comment saying where it's used |
| `frontend/pages/auth/login.html` | `no-useless-escape`: `\/` inside the character class of the regex that checks the `next` page after sign-in | Removed the backslash. The regex accepts and refuses exactly the same addresses as before (checked with safe and malicious examples) |
| `frontend/pages/auth/profile-management.html` | `no-empty`: errors from browser storage were silently swallowed at log out | Kept the safe behaviour, with a comment saying why it's ignored (same fix as the seeker side) |
| `backend/auth.js` | `no-implicit-coercion`: `1 * DAY` | `DAY`, with the length in the comment |

### Tests added with it

`backend/tests/auth.test.js` (29 tests, run by CI with `node --test`) checks the real routes, the real session
cookie and the real password hashing, with the database replaced by mocks:

- **Passwords:** saved as an Argon2id hash, never as text; a new salt each time; right and wrong passwords;
  old plain-text passwords still work and are upgraded to a hash at the next sign-in; a damaged hash can't crash sign-in.
- **Sign-up:** clean email, hashed password, unknown roles become job seeker, recruiters need a company name,
  bad forms (400) and existing emails (409) are refused without creating anything.
- **Sign-in:** a wrong password and an unknown email get the same 401 message (nobody can find out which emails
  have an account); the cookie is `HttpOnly` and `SameSite=Lax`; 1 day normally, 30 days with "Stay signed in".
- **Sessions:** `/me` knows who is signed in; forged or tampered cookies get 401; log out ends the session on the
  server, so a copied cookie stops working; signing in gives a new session ID (no session fixation).
- **Protected routes:** every personal route answers 401 without a sign-in, 403 with someone else's ID, and the
  profile page can't change a password or a role.

To check the tests really catch mistakes, 8 bugs were put into the code one at a time (no new session ID at
sign-in, a cookie readable by scripts, a log out that doesn't end the session, a profile anyone can read, any
role accepted at sign-up, a plain password saved, any password accepted, a 30-day normal sign-in).
The tests failed for every one of them.

To make `server.js` testable without MongoDB, it now only starts the server when run with `node server.js`
and exports the app for the tests. Starting the server works exactly as before.
