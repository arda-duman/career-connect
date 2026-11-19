// Career Connect: favorite (saved) job postings.
//
// Job seekers click the heart on a posting (Current job postings or the job page)
// to save it, then use the "Saved" filter to see only those jobs.
// Favorites are kept in this browser, one list per user, like unfinished applications:
//   localStorage "cc_favorites_<userId>" = { "<postingId>": { postingId, title, company, location, savedAt } }
//
// Nothing here touches the page, so the same code runs:
//   - in the browser:  <script src="/frontend/js/favorites.js"></script>  ->  window.Favorites
//   - in the CI tests: require("../../frontend/js/favorites.js")
// The storage functions take the storage (localStorage) as a parameter so tests can pass a fake one.

(function (root) {
    const PREFIX = "cc_favorites_";

    // Storage name for one user, or null when nobody is logged in
    function storageKey(userId) {
        return userId ? PREFIX + userId : null;
    }

    // { "<postingId>": favorite }. Never throws: a broken or blocked storage gives {}
    function load(storage, userId) {
        const key = storageKey(userId);
        if (!key || !storage) return {};
        try {
            const saved = JSON.parse(storage.getItem(key));
            return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
        } catch (err) {
            return {};
        }
    }

    // Returns false if it couldn't be saved (not logged in, storage full or blocked)
    function save(storage, userId, favorites) {
        const key = storageKey(userId);
        if (!key || !storage) return false;
        try {
            storage.setItem(key, JSON.stringify(favorites || {}));
            return true;
        } catch (err) {
            return false;
        }
    }

    function isFavorite(favorites, postingId) {
        return Boolean(postingId && favorites && favorites[postingId]);
    }

    // Adds the job if it isn't saved, removes it if it is.
    // Returns a new object (the old one isn't changed) and whether the job is now saved.
    // Keeps a few details so the job can still be named if the posting is taken down.
    function toggle(favorites, job, now) {
        const next = Object.assign({}, favorites || {});
        const id = job && job.postingId;
        if (!id) return { favorites: next, saved: false };

        if (next[id]) {
            delete next[id];
            return { favorites: next, saved: false };
        }
        next[id] = {
            postingId: id,
            title: job.title || "",
            company: job.company || "",
            location: job.location || "",
            savedAt: (now || new Date()).toISOString()
        };
        return { favorites: next, saved: true };
    }

    function count(favorites) {
        return Object.keys(favorites || {}).length;
    }

    // Only the saved jobs, keeping the list's order
    function onlySaved(jobs, favorites) {
        return (jobs || []).filter(job => isFavorite(favorites, job && job.postingId));
    }

    const Favorites = { PREFIX, storageKey, load, save, isFavorite, toggle, count, onlySaved };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = Favorites;      // Node (CI tests)
    } else {
        root.Favorites = Favorites;      // browser
    }
})(typeof window !== "undefined" ? window : globalThis);
