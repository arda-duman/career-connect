// Career Connect: shared code for the job seeker pages
// (seekerhomepage.html, applications.html, activity.html in frontend/pages/seeker/).
// Load it before each page's own script.

// Backend: server.js runs on port 3000
const API_BASE = "http://localhost:3000";
const API_URL = API_BASE + "/job-postings";
const APPS_URL = API_BASE + "/applications/user/";
const DETAIL_PAGE = "/frontend/pages/seeker/jobdetail.html";


// ---------- HELPERS ----------

// Creates an element with plain text (safe: posting text can't inject HTML)
function el(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function formatSalary(salary) {
    if (!salary || (salary.min == null && salary.max == null)) return null;
    const money = (n) => "$" + Number(n).toLocaleString();
    let text;
    if (salary.min != null && salary.max != null) text = money(salary.min) + " - " + money(salary.max);
    else if (salary.min != null) text = "From " + money(salary.min);
    else text = "Up to " + money(salary.max);
    return salary.period ? text + " / " + salary.period : text;
}

// "full-time" -> "Full-time", "onsite" -> "On-site"
function prettyLabel(value) {
    if (!value) return null;
    const special = { onsite: "On-site", "on-site": "On-site", remote: "Remote", hybrid: "Hybrid" };
    if (special[value.toLowerCase()]) return special[value.toLowerCase()];
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatPosted(date) {
    if (!date) return null;
    const days = Math.floor((Date.now() - new Date(date)) / 86400000);
    if (days <= 0) return "Posted today";
    if (days === 1) return "Posted yesterday";
    if (days < 30) return "Posted " + days + " days ago";
    return "Posted " + new Date(date).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}

// First letter of a name, for the logo squares and avatar
function initial(text) {
    return text ? text.trim().charAt(0).toUpperCase() : "?";
}

function emptyMessage(listEl, text) {
    listEl.innerHTML = "";
    listEl.appendChild(el("li", text, "cc-empty"));
}


    // "2026-11-02T..." -> "Nov 2, 2026"
function formatDate(date) {
    if (!date) return null;
    return new Date(date).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}

// Small line icons used on the job cards (fixed shapes, no user text inside)
const ICONS = {
    location: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    workplace: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-5h6v5"/>',
    type: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pay: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    deadline: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.7 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/>'
};

function icon(name, size = 16) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = ICONS[name];
    return svg;
}

// One fact on a card: icon + text (e.g. pin + "Montreal")
function fact(iconName, text, extraClass) {
    const item = el("li", null, "job-fact" + (extraClass ? " " + extraClass : ""));
    item.appendChild(icon(iconName));
    item.appendChild(el("span", text));
    return item;
}


// ---------- SIGNED-IN USER ----------

// Works with either way the login page might save the user
function getUser() {
    try {
        return JSON.parse(localStorage.getItem("user"))
            || JSON.parse(sessionStorage.getItem("currentUser"));
    } catch (err) {
        return null;
    }
}

const user = getUser();
const isRecruiter = Boolean(user && user.role === "recruiter");
const MY_POSTINGS_PAGE = "/frontend/pages/recruiter/my-postings.html";

// Current job postings, My applications and Activity are about finding and applying to jobs,
// so recruiters go to their own section, My postings, instead
// (the login page sends every account to Current job postings).
if (isRecruiter && /\/(seekerhomepage|applications|activity)\.html$/.test(window.location.pathname)) {
    window.location.replace(MY_POSTINGS_PAGE);
}
if (user && user.first_name) {
    document.getElementById("user-name").textContent = "Hi, " + user.first_name;
    document.getElementById("welcome").textContent = "Welcome, " + user.first_name + "!";
    document.getElementById("avatar").textContent = initial(user.first_name);
    document.getElementById("mini-avatar").textContent = initial(user.first_name);
}

// Recruiters use the same layout with their own sections:
// "Job recruiter" under the name, My postings instead of My applications, and no Activity.
function setUpRecruiterLayout() {
    document.getElementById("headline").textContent = "Job recruiter";

    const applicationsTab = document.querySelector('.cc-tab[href*="applications.html"]');
    if (applicationsTab) {
        applicationsTab.href = MY_POSTINGS_PAGE;
        applicationsTab.querySelector(".tab-long").textContent = "My postings";
        applicationsTab.querySelector(".tab-short").textContent = "Postings";
    }

    const activityTab = document.querySelector('.cc-tab[href*="activity.html"]');
    if (activityTab) activityTab.remove();

    // Jobs page: recruiters browse the postings rather than look for a job
    const searchCard = document.querySelector(".cc-search-card:has(#search-form)");
    if (searchCard) {
        searchCard.querySelector("h1").textContent = "Browse job postings";
        searchCard.querySelector(".cc-sub").textContent = "See every opening posted on Career Connect.";
    }
}
if (isRecruiter) setUpRecruiterLayout();

// Show the professional headline from the profile under the name, if there is one
async function loadHeadline() {
    if (!user || !user.id || isRecruiter) return;   // recruiters always show "Job recruiter"
    try {
        const res = await fetch(API_BASE + "/profile/" + encodeURIComponent(user.id));
        const data = await res.json();
        const headline = data.user && data.user.headline && data.user.headline.trim();
        if (res.ok && headline) document.getElementById("headline").textContent = headline;
    } catch (err) {
        // Keep "Job seeker" if the profile can't be loaded
    }
}
loadHeadline();

// Log out: forget the saved user, then go to the sign-in page (the link's href)
document.getElementById("logout").addEventListener("click", () => {
    try {
        localStorage.removeItem("user");
        sessionStorage.removeItem("currentUser");
    } catch (err) {
        // Storage blocked (private mode): nothing saved, so nothing to forget
    }
});


// ---------- SIGNED OUT ----------
// Visitors who aren't signed in see "Sign in" and "Register" in the header instead of
// "Log out" and an empty profile circle. Signing in brings them back to this page.

const LOGIN_PAGE = "/frontend/pages/auth/login.html";
const REGISTER_PAGE = "/frontend/pages/auth/registration.html";

// The sign-in page, with this page as the place to come back to.
// The login page reads "next" relative to its own folder (pages/auth/).
function signInUrl() {
    const here = window.location.pathname + window.location.search;
    const next = here.startsWith("/frontend/pages/auth/") ? here.slice("/frontend/pages/auth/".length)
        : here.startsWith("/frontend/pages/") ? "../" + here.slice("/frontend/pages/".length)
        : "";
    return LOGIN_PAGE + (next ? "?next=" + encodeURIComponent(next) : "");
}

// "Log in to see your applications." with "Log in" as a link
function signInMessage(text) {
    const message = document.createDocumentFragment();
    const link = el("a", "Log in");
    link.href = signInUrl();
    message.append(link, document.createTextNode(" " + text));
    return message;
}

function showSignedOutHeader() {
    const area = document.querySelector(".cc-user");
    if (!area) return;
    area.querySelectorAll(".cc-header-profile, #logout").forEach(item => { item.hidden = true; });

    const register = el("a", "Register", "cc-register");
    register.href = REGISTER_PAGE;
    const signIn = el("a", "Sign in", "cc-logout cc-signin");
    signIn.href = signInUrl();
    area.append(register, signIn);

    // Sidebar: "Sign in" instead of "View profile"
    const profileBtn = document.querySelector(".cc-profile-btn");
    if (profileBtn) {
        profileBtn.textContent = "Sign in";
        profileBtn.href = signInUrl();
    }
}
if (!user) showSignedOutHeader();


    // The applications list (used by My applications and Activity)
let applicationsRequest = null;
function fetchApplications() {
    const userId = user && (user.id || user._id);
    if (!applicationsRequest) {
        applicationsRequest = fetch(APPS_URL + encodeURIComponent(userId))
            .then(res => res.json().then(data => {
                if (!res.ok) throw new Error(data.message);
                return data.applications || [];
            }))
            .catch(err => {
                applicationsRequest = null;   // let the next try ask the server again
                throw err;
            });
    }
    return applicationsRequest;
}


// ---------- UNFINISHED APPLICATIONS STORAGE ----------
// The job page keeps drafts in this browser:
//   localStorage "cc_drafts_<userId>" = { "<postingId>": { title, company, savedAt, ... } }

function draftsKey() {
    return "cc_drafts_" + (user.id || user._id);
}

function loadDrafts() {
    try {
        return JSON.parse(localStorage.getItem(draftsKey())) || {};
    } catch (err) {
        return {};
    }
}

function writeDrafts(drafts) {
    try {
        localStorage.setItem(draftsKey(), JSON.stringify(drafts));
    } catch (err) {
        // Storage full or blocked: the draft just isn't saved, the page keeps working
    }
}
