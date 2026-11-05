// Automated tests for the profile management page (profile-management.html).
// node --test

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// Find profile-management.html anywhere inside the frontend folder
function findFile(folder, name) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    } else if (entry.name === name) {
      return full;
    }
  }
  return null;
}

const frontend = path.join(__dirname, "..", "..", "frontend");
const pagePath = findFile(frontend, "profile-management.html");
const html = pagePath ? fs.readFileSync(pagePath, "utf8") : "";
const backendRoutes = fs.readFileSync(path.join(__dirname, "..", "resumeUpload.js"), "utf8");

// Returns the opening tag of the element with this id, e.g. <input id="email" ...>
function tagWithId(id) {
  const match = html.match(new RegExp(`<[a-z]+[^>]*\\sid="${id}"[^>]*>`, "i"));
  return match ? match[0] : null;
}

test("the profile management page exists", () => {
  assert.ok(pagePath, "profile-management.html was not found in the frontend folder");
});

test("first name, last name and email are required fields", () => {
  for (const name of ["first_name", "last_name", "email"]) {
    const tag = html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`));
    assert.ok(tag, `no input named ${name}`);
    assert.match(tag[0], /\srequired/, `${name} is not marked required`);
  }
});

test("every label points to a field that exists", () => {
  const labels = [...html.matchAll(/<label[^>]*for="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(labels.length > 0);
  for (const id of labels) {
    assert.ok(tagWithId(id), `a label points to #${id}, but nothing has that id`);
  }
});

test("every <div> on the page is closed", () => {
  const opened = (html.match(/<div[\s>]/g) || []).length;
  const closed = (html.match(/<\/div>/g) || []).length;
  assert.strictEqual(closed, opened, `${opened} <div> tags are opened but ${closed} are closed`);
});

test("the About you counter starts at the field's character limit", () => {
  const limit = tagWithId("bio").match(/maxlength="(\d+)"/)[1];
  assert.match(html, new RegExp(`id="bio-char-counter">${limit} characters left<`));
  assert.match(html, new RegExp(`\\(${limit} - bio\\.value\\.length\\)`));
});

test("the page sends users who aren't logged in to the sign-in page", () => {
  assert.match(html, /sessionStorage\.getItem\("currentUser"\)/);
  assert.match(html, /window\.location\.replace\("login\.html"\)/);
});

test("the page loads and saves the profile through the profile API", () => {
  assert.ok(html.includes("fetch(`${API_URL}/profile/${user.id}`)"), "the profile is not loaded");
  assert.match(html, /\/profile\/\$\{user\.id\}`,\s*\{\s*method: "PUT"/, "the profile is not saved with PUT");
});

// ---------- Resume upload ----------

test("the page uploads, deletes and links to the resume through the resume API", () => {
  const resumeUrl = "/profile/${user.id}/resume";
  assert.ok(html.includes(resumeUrl), "the page never uses " + resumeUrl);
  assert.match(html, /\/resume`,\s*\{\s*method: "PUT"/, "the resume is not uploaded with PUT");
  assert.match(html, /\/resume`,\s*\{\s*method: "DELETE"/, "the resume is not deleted with DELETE");
});

test("the page sends the file under the field name the backend expects", () => {
  const backendField = backendRoutes.match(/upload\.single\("([^"]+)"\)/)[1];
  assert.ok(
    html.includes(`data.append("${backendField}"`),
    `the backend expects the file in a field called "${backendField}"`
  );
});

test("the file picker only offers PDF and Word files, like the backend allows", () => {
  const accept = tagWithId("resume").match(/accept="([^"]+)"/)[1].split(",").sort();
  assert.deepStrictEqual(accept, [".doc", ".docx", ".pdf"]);

  for (const type of ["application/pdf", "application/msword", "wordprocessingml.document"]) {
    assert.ok(backendRoutes.includes(type), `the backend no longer accepts ${type}`);
  }
});

test("the size shown on the page matches the backend's size limit", () => {
  const megabytes = backendRoutes.match(/fileSize:\s*(\d+)\s*\*\s*1024\s*\*\s*1024/)[1];
  assert.ok(
    html.includes(`${megabytes} MB max`),
    `the backend limit is ${megabytes} MB but the page says something else`
  );
});

test("the delete button is hidden until there is a resume", () => {
  assert.match(tagWithId("delete-resume"), /\shidden/);
  assert.match(html, /deleteButton\.hidden = false/);
  assert.match(html, /deleteButton\.hidden = true/);
});

test("deleting the resume asks for confirmation first", () => {
  assert.match(html, /<dialog id="delete-dialog">/);
  assert.match(html, /<button value="delete"/);
  assert.match(html, /deleteDialog\.returnValue !== "delete"/);
});

test("the resume file name is shown as text, not inserted as HTML", () => {
  // A file named <img src=x onerror=alert(1)>.pdf must not run as code
  assert.match(html, /querySelector\("\.resume-name"\)\.textContent = resume\.file_name/);
  assert.ok(!/innerHTML[^;]*file_name/.test(html), "the file name is put into innerHTML");
});

test("the resume section shows the upload date (AT-15.1)", () => {
  assert.match(html, /class="resume-date"/);
  assert.match(html, /new Date\(resume\.uploaded_at\)\.toLocaleDateString\(\)/);
});

test("there is a View resume link that opens the saved resume (AT-15.1)", () => {
  assert.match(
    html,
    /<a href="\$\{API_URL\}\/profile\/\$\{user\.id\}\/resume" target="_blank" id="view-resume">View resume<\/a>/
  );
});

test("the page passes the whole resume (name and date) to the resume section", () => {
  // Both the loaded profile and the upload response include file_name and uploaded_at
  assert.match(html, /showResume\(profile\.resume\)/);
  assert.match(html, /showResume\(result\)/);
});