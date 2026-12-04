// ESLint (static analysis) for the job seeker side, the recruiter side and the
// authentication feature of Career Connect.
// Run from the backend folder:  npm run lint
// The CI pipeline runs it on every push and pull request.
//
// What it checks: the recommended JavaScript rules (undefined names, unused code,
// unreachable code, ...) plus a few rules that catch common bugs (=== instead of ==,
// const/let instead of var). It reads the <script> parts of the seeker, recruiter
// and sign-in pages too.

// The packages are installed in backend/ (npm install there)
const path = require("path");
const fromBackend = name => require(require.resolve(name, { paths: [path.join(__dirname, "backend")] }));
const js = fromBackend("@eslint/js");
const globals = fromBackend("globals");
const html = fromBackend("eslint-plugin-html");

// Shared by every seeker page: what /frontend/js/seeker.js and the other
// /frontend/js scripts define for the pages that load them.
const SEEKER_SHARED = Object.fromEntries([
    "API_BASE", "API_URL", "APPS_URL", "DETAIL_PAGE", "el", "formatSalary", "prettyLabel",
    "formatPosted", "initial", "emptyMessage", "formatDate", "ICONS", "icon", "fact", "getUser",
    "user", "isRecruiter", "MY_POSTINGS_PAGE", "setUpRecruiterLayout", "loadHeadline",
    "LOGIN_PAGE", "REGISTER_PAGE", "signInUrl", "signInMessage", "showSignedOutHeader",
    "fetchApplications", "draftsKey", "loadDrafts", "writeDrafts",
    "Analytics", "Favorites"
].map(name => [name, "readonly"]));

const SHARED_RULES = {
    eqeqeq: ["error", "always", { null: "ignore" }],   // "==" hides type bugs ("1" == 1)
    "no-var": "error",
    "prefer-const": "warn",
    "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
    "no-shadow": ["warn", { builtinGlobals: false }],
    "no-implicit-coercion": ["warn", { allow: ["!!"] }],
    "no-throw-literal": "error",
    curly: ["error", "multi-line"]
};

module.exports = [
    js.configs.recommended,

    // Shared browser scripts (also loaded by the Node tests)
    {
        files: ["frontend/js/seeker.js", "frontend/js/analytics.js", "frontend/js/favorites.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: { ...globals.browser, module: "readonly", globalThis: "readonly" }
        },
        rules: {
            ...SHARED_RULES,
            // Names defined here are used by the pages that load the file
            "no-unused-vars": ["error", { vars: "local", args: "none", caughtErrors: "none" }],
            // seeker.js shares one scope with the page's own <script>,
            // so its "let applicationsRequest" can be reset by the page
            "no-redeclare": "error"
        }
    },

    // The <script> parts of the job seeker pages that load seeker.js
    {
        files: ["frontend/pages/seeker/seekerhomepage.html", "frontend/pages/seeker/applications.html",
                "frontend/pages/seeker/activity.html"],
        plugins: { html },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: { ...globals.browser, ...SEEKER_SHARED, applicationsRequest: "writable" }
        },
        rules: SHARED_RULES
    },

    // The job page has its own helpers (it doesn't load seeker.js), plus favorites.js
    {
        files: ["frontend/pages/seeker/jobdetail.html"],
        plugins: { html },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: { ...globals.browser, Favorites: "readonly" }
        },
        rules: SHARED_RULES
    },

    // ---------- RECRUITER SIDE ----------

    // The <script> parts of the recruiter pages (each page has its own code)
    {
        files: ["frontend/pages/recruiter/*.html"],
        plugins: { html },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: globals.browser
        },
        rules: SHARED_RULES
    },

    // Header and side card of the recruiter pages
    {
        files: ["frontend/js/recruiter-layout.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: globals.browser
        },
        rules: SHARED_RULES
    },

    // Recruiter routes (postings, applicants, status changes) and their tests (Node)
    {
        files: ["backend/job_postings.js", "backend/tests/recruiter-dashboard.test.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "commonjs",
            globals: globals.node
        },
        rules: SHARED_RULES
    },

    // ---------- AUTHENTICATION ----------

    // Sign-up, sign-in, sessions and password hashing (Node), and their tests
    {
        files: ["backend/auth.js", "backend/passwords.js", "backend/server.js", "backend/tests/auth.test.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "commonjs",
            globals: globals.node
        },
        rules: SHARED_RULES
    },

    // Log out + "session over" handling, loaded by every signed-in page
    {
        files: ["frontend/js/auth.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: globals.browser
        },
        rules: SHARED_RULES
    },

    // The <script> parts of the sign-in, registration and profile pages
    {
        files: ["frontend/pages/auth/login.html", "frontend/pages/auth/registration.html",
                "frontend/pages/auth/profile-management.html"],
        plugins: { html },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: globals.browser
        },
        rules: SHARED_RULES
    },
    // ---------- NOTIFICATIONS, RESUMES, MODELS AND SCRIPTS ----------

    // Notification routes and triggers, resume upload, the database models,
    // the one-time scripts and their tests (Node)
    {
        files: ["backend/notifications.js", "backend/notificationRoutes.js", "backend/notification_triggers.js",
                "backend/resumeUpload.js", "backend/models/*.js", "backend/scripts/*.js",
                "backend/tests/notifications.test.js", "backend/tests/notification_triggers.test.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "commonjs",
            globals: globals.node
        },
        rules: SHARED_RULES
    },

    // The notification bell, loaded by every signed-in page
    {
        files: ["frontend/js/notification_bell.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: globals.browser
        },
        rules: SHARED_RULES
    },
    // ---------- SEEKER TESTS ----------
    // The seeker tests (Node)
    {
        files: ["backend/tests/dashboard.test.js", "backend/tests/favorites.test.js", "backend/tests/job_postings.test.js"],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "commonjs",
            globals: globals.node
        },
        rules: SHARED_RULES
    }
];
