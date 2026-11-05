// Automated tests for the resume routes in resumeUpload.js.

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const Module = require("node:module");
const express = require("express");
 
// ---------- Fake User model ----------
// Records what the routes asked the database to do, and lets each test
// decide what the database "returns" (or whether it fails).
const fakeUser = {
  calls: [],
  storedUser: null,     // what findById finds
  shouldFail: false,    // make every database call throw
 
  // Also applies the update to storedUser, like MongoDB would,
  // so a later GET sees what was saved
  async findByIdAndUpdate(id, update) {
    this.calls.push({ method: "findByIdAndUpdate", id, update });
    if (this.shouldFail) throw new Error("database is down");
    this.storedUser = this.storedUser || {};
    if (update.$unset) {
      for (const field of Object.keys(update.$unset)) delete this.storedUser[field];
    } else {
      Object.assign(this.storedUser, update);
    }
    return {};
  },
 
  findById(id) {
    this.calls.push({ method: "findById", id });
    return {
      select: async () => {
        if (fakeUser.shouldFail) throw new Error("database is down");
        return fakeUser.storedUser;
      }
    };
  }
};
 
// Put the fake model where resumeUpload.js will look for ./models/User,
// so requiring the router never loads Mongoose or the real model.
const userModelPath = require.resolve(path.join(__dirname, "..", "models", "User"));
const fakeModule = new Module(userModelPath);
fakeModule.filename = userModelPath;
fakeModule.loaded = true;
fakeModule.exports = fakeUser;
require.cache[userModelPath] = fakeModule;
 
const router = require("../resumeUpload");
 
// ---------- Small test server ----------
let server;
let baseUrl;
 
before(async () => {
  const app = express();
  app.use("/profile", router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve); // port 0 = any free port
  });
  baseUrl = `http://localhost:${server.address().port}/profile`;
});
 
after(() => {
  server.close();
});
 
beforeEach(() => {
  fakeUser.calls = [];
  fakeUser.storedUser = null;
  fakeUser.shouldFail = false;
});
 
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
 
// Uploads a file the same way the profile page does
function uploadResume(content, type, fileName, fieldName = "resume") {
  const data = new FormData();
  data.append(fieldName, new Blob([content], { type }), fileName);
  return fetch(`${baseUrl}/user123/resume`, { method: "PUT", body: data });
}
 
// ---------- Uploading ----------
 
test("uploading a PDF saves it to the user and returns the file name", async () => {
  const response = await uploadResume("%PDF-1.4 fake pdf", PDF, "resume.pdf");
  const result = await response.json();
 
  assert.strictEqual(response.status, 200);
  assert.strictEqual(result.message, "Resume uploaded.");
  assert.strictEqual(result.file_name, "resume.pdf");
 
  assert.strictEqual(fakeUser.calls.length, 1);
  const { id, update } = fakeUser.calls[0];
  assert.strictEqual(id, "user123");
  assert.strictEqual(update.resume.file_name, "resume.pdf");
  assert.strictEqual(update.resume.content_type, PDF);
  assert.strictEqual(update.resume.data.toString(), "%PDF-1.4 fake pdf");
});
 
test("uploading saves and returns the upload date", async () => {
  const before = Date.now();
  const response = await uploadResume("%PDF", PDF, "resume.pdf");
  const result = await response.json();
 
  const saved = fakeUser.calls[0].update.resume.uploaded_at;
  assert.ok(saved instanceof Date, "uploaded_at was not saved as a date");
  assert.ok(saved.getTime() >= before && saved.getTime() <= Date.now(), "uploaded_at is not the upload time");
  assert.strictEqual(new Date(result.uploaded_at).getTime(), saved.getTime(), "the response has a different date");
});
 
test("replacing a resume keeps only the new one (AT-15.1)", async () => {
  await uploadResume("%PDF version 1", PDF, "resume_v1.pdf");
  const response = await uploadResume("%PDF version 2", PDF, "resume_v2.pdf");
  assert.strictEqual((await response.json()).file_name, "resume_v2.pdf");
 
  // The user has exactly one resume, and it is v2
  assert.strictEqual(fakeUser.storedUser.resume.file_name, "resume_v2.pdf");
 
  // Opening the resume now gives v2's content
  const opened = await fetch(`${baseUrl}/user123/resume`);
  assert.strictEqual(opened.headers.get("content-disposition"), 'inline; filename="resume_v2.pdf"');
  assert.strictEqual(await opened.text(), "%PDF version 2");
});
 
test("a rejected file doesn't touch the saved resume (AT-15.2)", async () => {
  await uploadResume("%PDF version 2", PDF, "resume_v2.pdf");
  await uploadResume("png bytes", "image/png", "photo.png");
  await uploadResume(Buffer.alloc(5 * 1024 * 1024 + 1), PDF, "big_resume.pdf");
 
  assert.strictEqual(fakeUser.storedUser.resume.file_name, "resume_v2.pdf");
  assert.strictEqual(fakeUser.storedUser.resume.data.toString(), "%PDF version 2");
});
 
test("after deleting, opening the resume returns 404 (AT-15.2)", async () => {
  await uploadResume("%PDF", PDF, "resume_v2.pdf");
  await fetch(`${baseUrl}/user123/resume`, { method: "DELETE" });
 
  assert.strictEqual(fakeUser.storedUser.resume, undefined);
  const opened = await fetch(`${baseUrl}/user123/resume`);
  assert.strictEqual(opened.status, 404);
});
 
test("Word files (.doc and .docx) are accepted", async () => {
  for (const [type, name] of [["application/msword", "resume.doc"], [DOCX, "resume.docx"]]) {
    const response = await uploadResume("word content", type, name);
    assert.strictEqual(response.status, 200, name + " was rejected");
  }
});
 
test("other file types are rejected and nothing is saved", async () => {
  for (const [type, name] of [["image/png", "photo.png"], ["text/plain", "notes.txt"]]) {
    const response = await uploadResume("not a resume", type, name);
    const result = await response.json();
 
    assert.strictEqual(response.status, 400, name + " was accepted");
    assert.strictEqual(result.message, "Please upload a PDF or Word document.");
  }
  assert.strictEqual(fakeUser.calls.length, 0);
});
 
test("a request with no file is rejected", async () => {
  const response = await fetch(`${baseUrl}/user123/resume`, { method: "PUT", body: new FormData() });
  const result = await response.json();
 
  assert.strictEqual(response.status, 400);
  assert.strictEqual(result.message, "Please upload a PDF or Word document.");
  assert.strictEqual(fakeUser.calls.length, 0);
});
 
test("a file of exactly 5 MB is accepted", async () => {
  const response = await uploadResume(Buffer.alloc(5 * 1024 * 1024), PDF, "big.pdf");
  assert.strictEqual(response.status, 200);
});
 
test("a file over 5 MB is rejected with the 'too large' message", async () => {
  const response = await uploadResume(Buffer.alloc(5 * 1024 * 1024 + 1), PDF, "huge.pdf");
  const result = await response.json();
 
  assert.strictEqual(response.status, 400);
  assert.match(result.message, /too large/);
  assert.strictEqual(fakeUser.calls.length, 0);
});
 
test("a file sent under the wrong form field name is rejected", async () => {
  const response = await uploadResume("%PDF", PDF, "resume.pdf", "cv");
  const result = await response.json();
 
  assert.strictEqual(response.status, 400);
  assert.strictEqual(result.message, "Could not upload the resume.");
});
 
test("a database error while saving returns a 500", async () => {
  fakeUser.shouldFail = true;
  const response = await uploadResume("%PDF", PDF, "resume.pdf");
  const result = await response.json();
 
  assert.strictEqual(response.status, 500);
  assert.strictEqual(result.message, "Could not save the resume.");
});
 
// ---------- Deleting ----------
 
test("deleting removes the resume from the user", async () => {
  const response = await fetch(`${baseUrl}/user123/resume`, { method: "DELETE" });
  const result = await response.json();
 
  assert.strictEqual(response.status, 200);
  assert.strictEqual(result.message, "Your resume was deleted.");
  assert.deepStrictEqual(fakeUser.calls[0], {
    method: "findByIdAndUpdate",
    id: "user123",
    update: { $unset: { resume: "" } }
  });
});
 
test("a database error while deleting returns a 500", async () => {
  fakeUser.shouldFail = true;
  const response = await fetch(`${baseUrl}/user123/resume`, { method: "DELETE" });
 
  assert.strictEqual(response.status, 500);
  assert.strictEqual((await response.json()).message, "Could not delete the resume.");
});
 
// ---------- Opening ----------
 
test("opening a saved resume sends the file with its type and name", async () => {
  fakeUser.storedUser = {
    resume: { file_name: "resume.pdf", content_type: PDF, data: Buffer.from("%PDF-1.4 saved") }
  };
 
  const response = await fetch(`${baseUrl}/user123/resume`);
 
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers.get("content-type"), PDF);
  assert.strictEqual(response.headers.get("content-disposition"), 'inline; filename="resume.pdf"');
  assert.strictEqual(await response.text(), "%PDF-1.4 saved");
});
 
test("opening a resume returns 404 when the user doesn't exist", async () => {
  fakeUser.storedUser = null;
  const response = await fetch(`${baseUrl}/nobody/resume`);
 
  assert.strictEqual(response.status, 404);
  assert.strictEqual((await response.json()).message, "No resume found.");
});
 
test("opening a resume returns 404 when the user has none", async () => {
  fakeUser.storedUser = {};
  const response = await fetch(`${baseUrl}/user123/resume`);
 
  assert.strictEqual(response.status, 404);
});
 
test("a database error while opening returns a 500", async () => {
  fakeUser.shouldFail = true;
  const response = await fetch(`${baseUrl}/user123/resume`);
 
  assert.strictEqual(response.status, 500);
  assert.strictEqual((await response.json()).message, "Could not open the resume.");
});
 