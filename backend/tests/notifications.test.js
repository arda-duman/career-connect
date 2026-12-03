// Automated tests for the notification routes
// Run with the CI pipeline.

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const router = require("../notificationRoutes");

// Lists the routes in notificationRoutes.js
function listRoutes() {
  return router.stack
    .filter((layer) => layer.route)
    .map((layer) => Object.keys(layer.route.methods)[0].toUpperCase() + " " + layer.route.path);
}

//load notifications
test("users can load their notifications (GET /notifications/user/:userId)", () => {
  assert.ok(listRoutes().includes("GET /user/:userId"));
});

//mark as read one
test("users can mark one notification as read (PATCH /notifications/:id/read)", () => {
  assert.ok(listRoutes().includes("PATCH /:id/read"));
});

//mark as read all
test("users can mark all notifications as read (PATCH /notifications/user/:userId/read-all)", () => {
  assert.ok(listRoutes().includes("PATCH /user/:userId/read-all"));
});

//server test
test("server.js registers the notification routes", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /app\.use\("\/notifications", require\("\.\/notificationRoutes"\)\)/);
});

//bell test
test("the bell script exists and uses the notification routes", () => {
  const file = path.join(__dirname, "..", "..", "frontend", "js", "notification_bell.js");
  const script = fs.readFileSync(file, "utf8");
  assert.ok(script.includes("/notifications/user/"), "the bell does not load notifications");
  assert.ok(script.includes("/read-all"), "the bell has no mark-all-as-read call");
});
