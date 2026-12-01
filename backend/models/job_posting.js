const mongoose = require('mongoose');

// Drafts can be unfinished. Published and archived postings need every required field.
function requiredToPublish(){
    return this.status !== "draft";
}

const screeningQuestionSchema = new mongoose.Schema(
    {
        text:{ type: String, required: true, trim: true, maxlength: 300},

        type:{ type: String, enum: ["yesno","short", "number","date"],
            default : "yesno"},
            required: { type: Boolean, default: true },
        

    },
    {_id: false}
);
const CATEGORIES = [
    "Software & IT",
    "Engineering",
    "Data & Analytics",
    "Design & Creative",
    "Marketing & Communications",
    "Sales",
    "Finance & Accounting",
    "Business & Administration",
    "Human Resources",
    "Health Care",
    "Education",
    "Customer Service",
    "Trades & Manufacturing",
    "Hospitality & Retail",
    "Other",
];
const documentSetting = {
    type: String,
    enum: ["required", "optional", "off"],

};


const jobPostingSchema = new mongoose.Schema({

postingNumber : { type: Number, unique: true, sparse: true},

postingId: { type: String, unique: true, sparse: true},

// archived: hidden from job seekers (no new applications), but kept with its
// applications so the recruiter can still review them or restore the posting
status: { type: String, enum: ["draft", "published", "archived"], default: "draft"},

title: { type : String, trim: true, maxlength: 150, required: [requiredToPublish, "Job title is required."] },

company:  { type: String, trim: true, maxlength: 150, required: [requiredToPublish, "Company name is required."] },

location: { type: String, trim: true, maxlength: 150, required: [requiredToPublish, "Location is required."] },
category: {
    type: String,
    enum: { values: CATEGORIES, message: "Choose a category from the list." },
    required: [requiredToPublish, "Category is required."],
},
workplace:      { type: String, enum: ["onsite", "hybrid", "remote"], default: "onsite" },

employmentType: { type: String, enum: ["full-time", "part-time", "contract", "internship"], default: "full-time" },
 
salary: {
      min:    { type: Number, min: 0 },
      max:    { type: Number, min: 0 },
      period: { type: String, enum: ["year", "hour"], default: "year" },
    },
 
description:  { type: String, trim: true, maxlength: 10000, required: [requiredToPublish, "Job description is required."] },
requirements: { type: String, trim: true, maxlength: 10000, required: [requiredToPublish, "Requirements are required."] },
 
    screeningQuestions: { type: [screeningQuestionSchema], default: [] },
   
    documents: {
      cv:          { ...documentSetting, default: "required" },
      coverLetter: { ...documentSetting, default: "optional" },
      transcript:  { ...documentSetting, default: "off" },
    },
 
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Contact email is not valid."],
      required: [requiredToPublish, "Contact email is required."],
    },
 
    deadline: { type: Date },
 
    // The employer who created it. Change "User" if your Users.js uses another model name.
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  {
    timestamps: true,              // adds createdAt and updatedAt
    collection: "job_postings",    // the collection name in MongoDB
  

});
jobPostingSchema.pre("validate", function(){
    const { min, max } = this.salary || {};
    if (min != null && max != null && min > max ) {
        this.invalidate("salary.min", "Minimum salary can't be greater than maximum salary.");
    }
});
jobPostingSchema.statics.CATEGORIES = CATEGORIES;
module.exports = mongoose.model("JobPosting", jobPostingSchema);