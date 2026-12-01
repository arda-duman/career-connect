// Tests for the authentication feature: sign-up, sign-in, sign-in sessions,
// log out and password hashing.
//
// Run by the CI pipeline (GitHub Actions). Like the other tests, they don't need
// MongoDB: the database calls (findOne, create, findById...) are replaced with
// stand-ins ("mocks"). Everything else is the real code: the real server.js
// routes, the real session cookie (express-session, kept in memory in tests)
// and the real Argon2 password hashing.
// Run them yourself from the backend folder with:  node --test
//
// Every test follows the same 3 steps:
//   1. Arrange: make the user the routes will "find" in the database
//   2. Act:     send a request to the route, like the browser would
//   3. Assert:  check the answer, the cookie and what was (or wasn't) saved

// Must be set before server.js is loaded: sessions need a secret, and
// NODE_ENV=test keeps sessions in memory instead of MongoDB.
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "auth-tests-secret";

const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const mongoose = require("mongoose");

const app = require("../server");
const User = require("../models/User");
const { hashPassword, verifyPassword, isHashed } = require("../passwords");
const { sessionMiddleware, requireRole, requireSelf } = require("../auth");

const DAY = 24 * 60 * 60 * 1000;


// ---------- The real app on a free port ----------

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);                       // 0 = any free port
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = "http://127.0.0.1:" + server.address().port;
});

after(() => server.close());

// Sends a request like the browser would. cookie = the session cookie to send back.
// Returns the status, the JSON body and the session cookie the server set (if any).
async function send(method, url, body, cookie) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(baseUrl + url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const setCookie = response.headers.getSetCookie().find((c) => c.startsWith("cc.sid=")) || null;
  let json = {};
  try { json = await response.json(); } catch { /* no JSON body */ }

  return {
    status: response.status,
    body: json,
    setCookie,                                    // full Set-Cookie line, with its flags
    cookie: setCookie ? setCookie.split(";")[0] : null, // "cc.sid=..." to send back
  };
}

// A user as the database would return it. The password is stored as given.
function makeUser(changes = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    first_name: "Maya",
    last_name: "Rodriguez",
    email: "maya@example.com",
    role: "seeker",
    company_name: "",
    ...changes,
  };
}

// The routes "find" this user by email (login) and by id (/me)
function mockUser(t, user) {
  t.mock.method(User, "findOne", async (query) => (query.email === user.email ? user : null));
  t.mock.method(User, "findById", () => ({ select: async () => user }));
}

// Signs the user in with this password and returns the session cookie
async function signIn(t, user, password, remember = false) {
  mockUser(t, user);
  const result = await send("POST", "/login", { email: user.email, password, remember });
  assert.strictEqual(result.status, 200, result.body.message);
  return result;
}


// ===================================================================
describe("Password hashing (passwords.js)", () => {

  test("a password is saved as an Argon2id hash, never as plain text", async () => {
    const stored = await hashPassword("correct horse battery");

    assert.ok(stored.startsWith("$argon2id$"), "should be an Argon2id hash");
    assert.ok(!stored.includes("correct horse battery"), "the password must not appear in what is saved");
    assert.strictEqual(isHashed(stored), true);
  });

  test("the same password gives a different hash each time (random salt)", async () => {
    const first = await hashPassword("same-password");
    const second = await hashPassword("same-password");

    assert.notStrictEqual(first, second, "two users with the same password get different hashes");
  });

  test("the right password matches the hash and a wrong one doesn't", async () => {
    const stored = await hashPassword("s3cret-pass");

    assert.strictEqual(await verifyPassword("s3cret-pass", stored), true);
    assert.strictEqual(await verifyPassword("s3cret-pasS", stored), false);
    assert.strictEqual(await verifyPassword("", stored), false);
  });

  test("old plain-text passwords still work, and are told apart from hashes", async () => {
    assert.strictEqual(isHashed("old-password"), false);
    assert.strictEqual(await verifyPassword("old-password", "old-password"), true);
    assert.strictEqual(await verifyPassword("wrong", "old-password"), false);
  });

  test("a damaged hash or a missing value counts as a wrong password (no crash)", async () => {
    assert.strictEqual(await verifyPassword("anything", "$argon2id$v=19$broken"), false);
    assert.strictEqual(await verifyPassword(undefined, "x"), false);
    assert.strictEqual(await verifyPassword("x", undefined), false);
  });
});


// ===================================================================
describe("Session helpers (auth.js)", () => {

  test("the server refuses to start without a SESSION_SECRET", () => {
    const saved = process.env.SESSION_SECRET;
    delete process.env.SESSION_SECRET;
    try {
      assert.throws(() => sessionMiddleware(), /SESSION_SECRET/);
    } finally {
      process.env.SESSION_SECRET = saved;
    }
  });

  // Runs a middleware with a fake request and reports what it answered
  function run(middleware, req) {
    const res = {
      statusCode: null,
      status(code) { this.statusCode = code; return this; },
      json() { return this; },
    };
    let calledNext = false;
    middleware(req, res, () => { calledNext = true; });
    return { status: res.statusCode, calledNext };
  }

  test("requireRole lets the right kind of account through and stops the others (403)", () => {
    const recruiterOnly = requireRole("recruiter");

    assert.deepStrictEqual(run(recruiterOnly, { user: { id: "1", role: "recruiter" } }), { status: null, calledNext: true });
    assert.deepStrictEqual(run(recruiterOnly, { user: { id: "1", role: "seeker" } }), { status: 403, calledNext: false });
  });

  test("requireSelf only allows a user's own ID in the URL (403 otherwise)", () => {
    const ownProfile = requireSelf("id");

    assert.deepStrictEqual(run(ownProfile, { user: { id: "abc" }, params: { id: "abc" } }), { status: null, calledNext: true });
    assert.deepStrictEqual(run(ownProfile, { user: { id: "abc" }, params: { id: "xyz" } }), { status: 403, calledNext: false });
  });
});


// ===================================================================
describe("Sign-up: POST /register", () => {

  const NEW_SEEKER = {
    first_name: "Maya",
    last_name: "Rodriguez",
    email: "  Maya@Example.COM ",
    password: "long-enough-1",
  };

  test("creates a job seeker account with a hashed password and a clean email", async (t) => {
    t.mock.method(User, "findOne", async () => null);
    const create = t.mock.method(User, "create", async (doc) => doc);

    const result = await send("POST", "/register", NEW_SEEKER);

    assert.strictEqual(result.status, 201, result.body.message);
    const saved = create.mock.calls[0].arguments[0];
    assert.strictEqual(saved.email, "maya@example.com", "email is trimmed and lower-cased");
    assert.strictEqual(saved.role, "seeker");
    assert.notStrictEqual(saved.password, NEW_SEEKER.password, "the plain password is never saved");
    assert.strictEqual(await verifyPassword(NEW_SEEKER.password, saved.password), true);
    assert.strictEqual(result.cookie, null, "signing up doesn't sign you in");
  });

  test("an unknown role can't be used to make a special account: it becomes a job seeker", async (t) => {
    t.mock.method(User, "findOne", async () => null);
    const create = t.mock.method(User, "create", async (doc) => doc);

    await send("POST", "/register", { ...NEW_SEEKER, role: "admin" });

    assert.strictEqual(create.mock.calls[0].arguments[0].role, "seeker");
  });

  test("a recruiter must give a company name, and it is saved with the account", async (t) => {
    t.mock.method(User, "findOne", async () => null);
    const create = t.mock.method(User, "create", async (doc) => doc);

    const missing = await send("POST", "/register", { ...NEW_SEEKER, role: "recruiter" });
    const ok = await send("POST", "/register", { ...NEW_SEEKER, role: "recruiter", company_name: " Northwind Labs " });

    assert.strictEqual(missing.status, 400);
    assert.strictEqual(ok.status, 201, ok.body.message);
    assert.strictEqual(create.mock.callCount(), 1, "only the complete form creates an account");
    assert.strictEqual(create.mock.calls[0].arguments[0].role, "recruiter");
    assert.strictEqual(create.mock.calls[0].arguments[0].company_name, "Northwind Labs");
  });

  test("missing fields or a password under 8 characters are refused (400)", async (t) => {
    const findOne = t.mock.method(User, "findOne", async () => null);
    const create = t.mock.method(User, "create", async (doc) => doc);

    const forms = [
      { ...NEW_SEEKER, password: "short" },
      { ...NEW_SEEKER, first_name: "   " },
      { ...NEW_SEEKER, email: undefined },
      { ...NEW_SEEKER, password: 12345678 },       // not text
      {},
    ];
    for (const form of forms) {
      const result = await send("POST", "/register", form);
      assert.strictEqual(result.status, 400, JSON.stringify(form));
    }
    assert.strictEqual(findOne.mock.callCount(), 0, "the database isn't even asked");
    assert.strictEqual(create.mock.callCount(), 0);
  });

  test("an email that already has an account is refused (409), whatever its capitals", async (t) => {
    t.mock.method(User, "findOne", async (query) => (query.email === "maya@example.com" ? makeUser() : null));
    const create = t.mock.method(User, "create", async (doc) => doc);

    const result = await send("POST", "/register", NEW_SEEKER);

    assert.strictEqual(result.status, 409);
    assert.strictEqual(create.mock.callCount(), 0);
  });
});


// ===================================================================
describe("Sign-in: POST /login", () => {

  test("a wrong password and an unknown email get the same answer (401, no cookie)", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    mockUser(t, user);

    const wrongPassword = await send("POST", "/login", { email: user.email, password: "wrong-password" });
    const unknownEmail = await send("POST", "/login", { email: "nobody@example.com", password: "right-password" });

    assert.strictEqual(wrongPassword.status, 401);
    assert.strictEqual(unknownEmail.status, 401);
    // Same message, so nobody can find out which emails have an account
    assert.strictEqual(wrongPassword.body.message, unknownEmail.body.message);
    assert.strictEqual(wrongPassword.cookie, null);
    assert.strictEqual(unknownEmail.cookie, null);
  });

  test("missing email or password is refused (400)", async () => {
    assert.strictEqual((await send("POST", "/login", { email: "maya@example.com" })).status, 400);
    assert.strictEqual((await send("POST", "/login", { password: "x" })).status, 400);
    assert.strictEqual((await send("POST", "/login", {})).status, 400);
  });

  test("the right password signs in: safe session cookie, and no password in the answer", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });

    const result = await signIn(t, user, "right-password");

    assert.strictEqual(result.body.user.email, user.email);
    assert.strictEqual(result.body.user.role, "seeker");
    assert.strictEqual(result.body.user.password, undefined, "the password (even hashed) is never sent back");

    assert.ok(result.setCookie, "a session cookie is set");
    assert.match(result.setCookie, /HttpOnly/i, "page scripts can't read the cookie");
    assert.match(result.setCookie, /SameSite=Lax/i, "other websites can't send requests with it");
  });

  test("the email is matched whatever its capitals and spaces", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    mockUser(t, user);

    const result = await send("POST", "/login", { email: "  MAYA@example.com ", password: "right-password" });

    assert.strictEqual(result.status, 200, result.body.message);
  });

  test("a normal sign-in lasts 1 day; \"Stay signed in\" lasts 30 days", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });

    const normal = await signIn(t, user, "right-password", false);
    const remembered = await signIn(t, user, "right-password", true);

    const lifetime = (setCookie) => new Date(/Expires=([^;]+)/i.exec(setCookie)[1]).getTime() - Date.now();
    const hour = 60 * 60 * 1000;
    assert.ok(Math.abs(lifetime(normal.setCookie) - DAY) < hour, "about 1 day");
    assert.ok(Math.abs(lifetime(remembered.setCookie) - 30 * DAY) < hour, "about 30 days");
  });

  test("an old plain-text password is replaced by a hash the first time it's used", async (t) => {
    const user = makeUser({ password: "legacy-password" });
    const updateOne = t.mock.method(User, "updateOne", async () => ({ modifiedCount: 1 }));

    await signIn(t, user, "legacy-password");

    assert.strictEqual(updateOne.mock.callCount(), 1);
    const [filter, change] = updateOne.mock.calls[0].arguments;
    assert.strictEqual(String(filter._id), String(user._id));
    assert.ok(isHashed(change.password), "the new value is a hash");
    assert.strictEqual(await verifyPassword("legacy-password", change.password), true);
  });

  test("an account that already has a hash isn't rewritten at sign-in", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const updateOne = t.mock.method(User, "updateOne", async () => ({ modifiedCount: 1 }));

    await signIn(t, user, "right-password");

    assert.strictEqual(updateOne.mock.callCount(), 0);
  });
});


// ===================================================================
describe("Sessions: GET /me and POST /logout", () => {

  test("the session cookie tells the server who is signed in", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const { cookie } = await signIn(t, user, "right-password");

    const me = await send("GET", "/me", undefined, cookie);

    assert.strictEqual(me.status, 200, me.body.message);
    assert.strictEqual(me.body.user.email, user.email);
  });

  test("without a cookie, or with a forged one, /me answers 401", async () => {
    const none = await send("GET", "/me");
    const forged = await send("GET", "/me", undefined, "cc.sid=s%3Afake-session-id.fake-signature");

    assert.strictEqual(none.status, 401);
    assert.strictEqual(forged.status, 401);
  });

  test("a cookie whose signature was changed is refused (401)", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const { cookie } = await signIn(t, user, "right-password");

    // Change the last character of the signature
    const tampered = cookie.slice(0, -1) + (cookie.endsWith("A") ? "B" : "A");
    const me = await send("GET", "/me", undefined, tampered);

    assert.strictEqual(me.status, 401);
  });

  test("log out ends the session on the server: the old cookie stops working", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const { cookie } = await signIn(t, user, "right-password");

    const logout = await send("POST", "/logout", undefined, cookie);
    const me = await send("GET", "/me", undefined, cookie);

    assert.strictEqual(logout.status, 200);
    assert.match(logout.setCookie || "", /cc\.sid=;/, "the browser is told to delete the cookie");
    assert.strictEqual(me.status, 401, "a copied cookie can't be reused after log out");
  });

  test("signing in again gives a new session ID and ends the old one", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const first = await signIn(t, user, "right-password");

    // Sign in again while sending the first cookie (like a session ID planted by someone else)
    const second = await send("POST", "/login", { email: user.email, password: "right-password" }, first.cookie);

    assert.strictEqual(second.status, 200);
    assert.notStrictEqual(second.cookie, first.cookie, "a new session ID after sign-in");
    assert.strictEqual((await send("GET", "/me", undefined, first.cookie)).status, 401, "the old ID is useless");
    assert.strictEqual((await send("GET", "/me", undefined, second.cookie)).status, 200);
  });

  test("if the account was deleted, /me asks to sign in again (401)", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const { cookie } = await signIn(t, user, "right-password");
    t.mock.method(User, "findById", () => ({ select: async () => null }));

    const me = await send("GET", "/me", undefined, cookie);

    assert.strictEqual(me.status, 401);
  });
});


// ===================================================================
describe("Protected routes need the right account", () => {

  test("every personal route answers 401 when nobody is signed in", async (t) => {
    const findById = t.mock.method(User, "findById", () => ({ select: async () => makeUser() }));
    const someone = String(new mongoose.Types.ObjectId());
    const requests = [
      ["GET", "/me"],
      ["GET", "/profile/" + someone],
      ["PUT", "/profile/" + someone, { first_name: "X", last_name: "Y", email: "x@y.com" }],
      ["GET", "/profile/" + someone + "/resume"],
      ["DELETE", "/profile/" + someone + "/resume"],
      ["POST", "/applications", { jobId: someone }],
      ["GET", "/applications/user/" + someone],
      ["DELETE", "/applications/" + someone],
      ["GET", "/notifications/user/" + someone],
      ["PATCH", "/notifications/user/" + someone + "/read-all"],
    ];

    for (const [method, url, body] of requests) {
      const result = await send(method, url, body);
      assert.strictEqual(result.status, 401, method + " " + url + " should need a sign-in");
    }
    assert.strictEqual(findById.mock.callCount(), 0, "no account data is read without a sign-in");
  });

  test("a signed-in user can't open someone else's profile, applications or notifications (403)", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const { cookie } = await signIn(t, user, "right-password");
    const other = String(new mongoose.Types.ObjectId());

    for (const url of ["/profile/" + other, "/applications/user/" + other, "/notifications/user/" + other]) {
      const result = await send("GET", url, undefined, cookie);
      assert.strictEqual(result.status, 403, url);
    }
  });

  test("the profile page can't change a password or a role, even if the request tries", async (t) => {
    const user = makeUser({ password: await hashPassword("right-password") });
    const { cookie } = await signIn(t, user, "right-password");
    const update = t.mock.method(User, "findByIdAndUpdate", () => ({ select: async () => user }));

    const result = await send("PUT", "/profile/" + user._id, {
      first_name: "Maya",
      last_name: "Rodriguez",
      email: "maya@example.com",
      password: "hacked-password",
      role: "recruiter",
    }, cookie);

    assert.strictEqual(result.status, 200, result.body.message);
    const changes = update.mock.calls[0].arguments[1].$set;
    assert.strictEqual(changes.password, undefined);
    assert.strictEqual(changes.role, undefined);
    assert.strictEqual(String(update.mock.calls[0].arguments[0]), String(user._id), "only the signed-in user is updated");
  });
});
