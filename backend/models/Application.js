const mongoose = require("mongoose");
const Counter = require("./Counter");

// The five statuses required by the Sprint 2 spec.
const STATUSES = ["Applied", "Under Review", "Interview", "Offered", "Rejected"];

const applicationSchema = new mongoose.Schema(
  {
    // Confirmation number, e.g. 42 -> "APP-00042"
    applicationNumber: { type: Number, unique: true, sparse: true },
    applicationId: { type: String, unique: true, sparse: true },

    job: { type: mongoose.Schema.Types.ObjectId, ref: "JobPosting", required: true },
    applicant: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    coverLetter: { type: String, trim: true, maxlength: 5000 },
    answers: [
      {
        _id: false,
        question: { type: String, required: true },
        answer: { type: String, default: "" },
      },
    ],

    status: { type: String, enum: STATUSES, default: "Applied" },

    // Every status change, so the applicant can see the timeline.
    statusHistory: [
      {
        _id: false,
        status: { type: String, enum: STATUSES, required: true },
        changedAt: { type: Date, default: Date.now },
        note: { type: String, trim: true },
      },
    ],
  },
  { timestamps: true, collection: "applications" } // createdAt = submission time
);

// A user can apply to the same posting only once.
applicationSchema.index({ job: 1, applicant: 1 }, { unique: true });

// On first save: give it a confirmation number and start the history.
applicationSchema.pre("save", async function () {
  if (!this.isNew) return;
  this.applicationNumber = await Counter.next("application");
  this.applicationId = "APP-" + String(this.applicationNumber).padStart(5, "0");
  this.statusHistory.push({ status: this.status });
});

applicationSchema.methods.setStatus = function (status, note) {
  this.status = status;
  this.statusHistory.push({ status, note });
};

applicationSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model("Application", applicationSchema);