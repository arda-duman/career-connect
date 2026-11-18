const mongoose = require('mongoose');

// Shared contract: use these constants, don't type the strings by hand elsewhere.
const NOTIFICATION_TYPES = Object.freeze({
  APPLICATION_UPDATE: 'APPLICATION_UPDATE', // seeker: recruiter changed their application status
  INTERVIEW_INVITE: 'INTERVIEW_INVITE',     // seeker: an interview was scheduled
  DEADLINE_REMINDER: 'DEADLINE_REMINDER',   // posting closing soon, interview tomorrow
  NEW_APPLICATION: 'NEW_APPLICATION',       // recruiter: someone applied to their posting
});

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: Object.values(NOTIFICATION_TYPES), required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    link: { type: String, default: null }, // page to open on click, e.g. "/pages/seeker/jobdetail.html?id=123"
    isRead: { type: Boolean, default: false },
    // Reminders set this so the same reminder is never sent twice, e.g. "deadline:<jobId>:<userId>"
    dedupeKey: { type: String, default: undefined },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }
);

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = Notification;
module.exports.NOTIFICATION_TYPES = NOTIFICATION_TYPES;