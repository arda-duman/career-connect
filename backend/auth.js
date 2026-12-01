// ===== Sign-in sessions =====
//
// How it works:
//   1. POST /login checks the password, then saves the user's ID and role in a
//      session. Sessions are stored in MongoDB (the "sessions" collection), so
//      restarting the server doesn't sign everyone out.
//   2. The browser only gets a cookie with the session's random ID, signed with
//      SESSION_SECRET. It sends the cookie back on every request by itself.
//   3. requireAuth reads the session and puts the signed-in user on req.user.
//      Routes use req.user.id, never a user ID sent by the page, because anyone
//      can change what the page sends.

const session = require("express-session");
const { MongoStore } = require("connect-mongo");

const DAY = 24 * 60 * 60 * 1000;
const REMEMBER_ME = 30 * DAY; // "Stay signed in" was checked
const NORMAL = DAY;           // otherwise (1 day)

function sessionMiddleware() {
    if (!process.env.SESSION_SECRET) {
        throw new Error("SESSION_SECRET is missing from backend/.env");
    }

    return session({
        name: "cc.sid",
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false, // no cookie until someone signs in
        // Tests run without a database, so they keep sessions in memory
        store: process.env.NODE_ENV === "test" ? undefined : MongoStore.create({
            mongoUrl: process.env.MONGODB_URI,
            dbName: "career_connect_dev",
            collectionName: "sessions",
            ttl: REMEMBER_ME / 1000 // MongoDB deletes old sessions by itself
        }),
        cookie: {
            httpOnly: true,  // page scripts can't read the cookie
            sameSite: "lax", // other websites can't send requests with it
            secure: process.env.NODE_ENV === "production", // HTTPS only once deployed
            maxAge: NORMAL
        }
    });
}

// Starts a session for a user who just gave the right password.
// regenerate() gives them a new session ID, so an ID planted before sign-in is useless.
function signIn(req, user, remember) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((error) => {
            if (error) return reject(error);
            req.session.userId = String(user._id);
            req.session.role = user.role || "seeker";
            req.session.cookie.maxAge = remember ? REMEMBER_ME : NORMAL;
            req.session.save((saveError) => (saveError ? reject(saveError) : resolve()));
        });
    });
}

// Ends the session on the server and removes the cookie
function signOut(req, res) {
    return new Promise((resolve) => {
        req.session.destroy(() => {
            res.clearCookie("cc.sid");
            resolve();
        });
    });
}

// Stops requests from people who aren't signed in (401).
// Otherwise puts them on req.user = { id, role }.
function requireAuth(req, res, next) {
    if (!req.session || !req.session.userId) {
        return res.status(401).json({ message: "Please sign in again." });
    }
    req.user = { id: req.session.userId, role: req.session.role };
    next();
}

// Use after requireAuth: only this kind of account may continue (403 otherwise).
// Example: requireRole("recruiter")
function requireRole(role) {
    return (req, res, next) => {
        if (req.user.role !== role) {
            return res.status(403).json({ message: "Your account can't do this." });
        }
        next();
    };
}

// Use after requireAuth on routes with a user ID in the URL, like /profile/:id.
// The ID must be the signed-in user's own, so nobody can open someone else's data.
function requireSelf(param) {
    return (req, res, next) => {
        if (req.params[param] !== req.user.id) {
            return res.status(403).json({ message: "You can only see your own account." });
        }
        next();
    };
}

module.exports = { sessionMiddleware, signIn, signOut, requireAuth, requireRole, requireSelf };
