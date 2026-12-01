// I created a category field for job postings.
// However, postings created before the Category field existed have no category,
// so they can't be archived or saved until they get one. This gives them "Other".
// Recruiters can then pick the right category by editing the posting.
// HOW TO RUN: From the backend folder, run:  node scripts/set_category_for_jobpostings.js


const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const JobPosting = require("../models/job_posting");

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing from backend/.env");
  }
  await mongoose.connect(process.env.MONGODB_URI, { dbName: "career_connect_dev" });

  // Drafts can stay without a category; only published and archived postings need one
  const result = await JobPosting.updateMany(
    { status: { $ne: "draft" }, category: { $in: [null, ""] } },
    { $set: { category: "Other" } }
  );
  console.log("Postings given the category \"Other\": " + result.modifiedCount);
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());