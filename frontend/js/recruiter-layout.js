// Career Connect: header and side card of the recruiter pages
// (my-postings.html, applicants.html, create-job-posting.html in frontend/pages/recruiter/).
//
// The recruiter pages use the same layout as the job seeker pages (seeker.css):
// "Hi, <name>" with an avatar in the header, and a profile card with the sections on the left.
// This fills in the signed-in recruiter's name, first letter and company.
// Each page still checks the user and handles Log out in its own script.

(function () {
    // Editing a posting (create-job-posting.html?id=...) is part of My postings, not "Post a job"
    if (new URLSearchParams(window.location.search).get("id")) {
        const postTab = document.querySelector('.cc-tab[href="create-job-posting.html"]');
        const postingsTab = document.querySelector('.cc-tab[href="my-postings.html"]');
        if (postTab && postingsTab) {
            postTab.removeAttribute("aria-current");
            postingsTab.setAttribute("aria-current", "page");
        }
    }

    // The login page saves the user in sessionStorage, or in localStorage
    // when "Stay signed in" is ticked. Read in the same order as the other pages
    // (seeker.js, the profile page), so every page shows the same person.
    let user = null;
    try {
        user = JSON.parse(localStorage.getItem("user") || sessionStorage.getItem("currentUser"));
    } catch (err) {
        user = null;   // nothing readable: keep the placeholders
    }
    if (!user) return;

    function setText(id, text) {
        const node = document.getElementById(id);
        if (node) node.textContent = text;
    }

    const firstName = (user.first_name || "").trim();
    const company = (user.company_name || "").trim();
    const letter = (firstName || company || "?").charAt(0).toUpperCase();

    setText("mini-avatar", letter);
    setText("avatar", letter);
    if (firstName) {
        setText("user-name", "Hi, " + firstName);
        setText("welcome", "Welcome, " + firstName + "!");
    }
    setText("headline", company ? "Recruiter at " + company : "Job recruiter");
})();
