const Notification = require('./models/Notification');
const { NOTIFICATION_TYPES } = require('./models/Notification');

/**
 * Create a notification for one user.
 * Returns the new notification, or null if it was a duplicate (same dedupeKey).
 */
async function createNotification({ userId, type, title, message, link = null, dedupeKey }) {
  if (!userId) throw new Error('createNotification: userId is required');
  if (!Object.values(NOTIFICATION_TYPES).includes(type)) {
    throw new Error(`createNotification: unknown type "${type}"`);
  }
  try {
    return await Notification.create({ userId, type, title, message, link, dedupeKey });
  } catch (err) {
    if (err.code === 11000 && dedupeKey) return null; // already sent, skip
    throw err;
  }
}

/**
 * Same as createNotification but never throws.
 * Use this in triggers so a notification problem never breaks the real action
 * (applying to a job, changing a status, etc.).
 */
async function notifySafely(params) {
  try {
    return await createNotification(params);
  } catch (err) {
    console.error('[notifications] failed:', err.message);
    return null;
  }
}

module.exports = { createNotification, notifySafely, NOTIFICATION_TYPES };