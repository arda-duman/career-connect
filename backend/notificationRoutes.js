// Routes (frontend/js/notifications.js)
// Notifications are created by the triggers through createNotification / notifySafely
// in notifications.js; read and mark as read
const express = require("express");
const Notification = require("./models/Notification");
const { requireAuth, requireSelf } = require("./auth");

const router = express.Router();

const isObjectId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

// How many notifications the bell shows at most. If more 9+ will show
const LIST_LIMIT = 9;

// GET /notifications/user/<userId>
// The newest notifications of the signed-in user (<userId> must be their own ID),
// plus how many are unread.
router.get("/user/:userId", requireAuth, requireSelf("userId"), async (req, res) => {
  try {
    const userId = req.user.id;

    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(LIST_LIMIT),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    res.json({ notifications, unreadCount });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not load your notifications." });
  }
});

// PATCH /notifications/user/<userId>/read-all
// Marks every notification of the signed-in user as read.
router.patch("/user/:userId/read-all", requireAuth, requireSelf("userId"), async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await Notification.updateMany({ userId, isRead: false }, { isRead: true });
    res.json({ message: "All notifications marked as read.", updated: result.modifiedCount });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not update your notifications." });
  }
});

// PATCH /notifications/<notificationId>/read
// Only the signed-in user's own notifications can be marked.
router.patch("/:id/read", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    if (!isObjectId(id)) {
      return res.status(400).json({ message: "Invalid notification." });
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: id, userId },
      { isRead: true },
      { returnDocument: "after" }
    );
    if (!notification) {
      return res.status(404).json({ message: "Notification not found." });
    }

    res.json({ message: "Notification marked as read.", notification });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not update the notification." });
  }
});

module.exports = router;
