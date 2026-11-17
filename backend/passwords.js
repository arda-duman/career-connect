// Password hashing, so passwords are never stored as plain text.
//
// Uses Argon2id (the "argon2" package). Each password gets its own random
// salt, so two users with the same password still get different hashes.
// What we store contains the settings, the salt and the hash, e.g.
//
//   $argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>

const argon2 = require("argon2");

// True if this stored password is already a hash (and not old plain text)
function isHashed(stored) {
  return typeof stored === "string" && stored.startsWith("$argon2");
}

// Turns a password into the text we save in the database
async function hashPassword(password) {
  return argon2.hash(password, { type: argon2.argon2id });
}

// Checks a password someone typed against what is saved in the database.
async function verifyPassword(password, stored) {
  if (typeof password !== "string" || typeof stored !== "string") return false;

  if (!isHashed(stored)) {
    return password === stored;
  }

  try {
    // argon2.verify reads the settings and salt from the stored hash
    return await argon2.verify(stored, password);
  } catch {
    // A damaged hash in the database counts as a wrong password
    return false;
  }
}

module.exports = { hashPassword, verifyPassword, isHashed };