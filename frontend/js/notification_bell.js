/*
  Career Connect: notification bell (Feature 3: Notifications and Reminders)

  Add these two lines to any page where the user is signed in:
    in <head>:          <link rel="stylesheet" href="../../css/notifications.css">
    before </body>:     <script src="../../js/notifications.js"></script>
    (change ../../ so it points at the frontend folder from that page)

  Where the bell appears:
    1. inside an element with the data-notifications attribute, if the page has one
    2. otherwise in the header, just before the Log out / Sign out link
    3. otherwise floating in the top-right corner

  Data comes from backend/notificationRoutes.js:
    GET   /notifications/user/:userId           -> { notifications, unreadCount }
    PATCH /notifications/:id/read               body { userId }
    PATCH /notifications/user/:userId/read-all
*/
(function () {
  const API = "http://localhost:3000";
  const REFRESH_MS = 30 * 1000; // check for new notifications every 30 seconds

  // The frontend folder, found from this file's own address (frontend/js/notifications.js)
  const FRONTEND_ROOT = new URL("../", document.currentScript.src);

  // Short label and colour for each type (same names as NOTIFICATION_TYPES in the model)
  const TYPES = {
    APPLICATION_UPDATE: "Application update",
    INTERVIEW_INVITE:   "Interview",
    DEADLINE_REMINDER:  "Reminder",
    NEW_APPLICATION:    "New applicant"
  };

  // Only signed-in users get a bell
  let user = null;
  try {
   user = JSON.parse(localStorage.getItem("user")) || JSON.parse(sessionStorage.getItem("currentUser"));
  } catch {
    return;
  }
  if (!user || !user.id) return;


  // ---------- HELPERS ----------

  // Creates an element with plain text (never HTML, so messages can't inject anything)
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Links are saved like "/frontend/pages/..." or "/pages/...": both open the right page
  function resolveLink(link) {
    if (!link) return null;
    if (/^https?:\/\//i.test(link)) return link;
    const pathInFrontend = link.replace(/^\/+/, "").replace(/^frontend\//, "");
    return new URL(pathInFrontend, FRONTEND_ROOT).href;
  }

  function timeAgo(date) {
    const minutes = Math.floor((Date.now() - new Date(date)) / 60000);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return minutes + " min ago";
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + " h ago";
    const days = Math.floor(hours / 24);
    if (days === 1) return "Yesterday";
    if (days < 7) return days + " days ago";
    return new Date(date).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  }

  async function request(path, options) {
    const response = await fetch(API + path, options);
    if (!response.ok) throw new Error("Request failed: " + path);
    return response.json();
  }


  // ---------- BUILD THE BELL ----------

   // The bell drawing, built element by element with DOM methods
  function bellIcon() {
    const SVG = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(SVG, "svg");
    const attributes = {
      viewBox: "0 0 24 24", width: "20", height: "20", "aria-hidden": "true", fill: "none",
      stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round"
    };
    for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
    for (const shape of ["M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9", "M13.7 21a2 2 0 0 1-3.4 0"]) {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", shape);
      svg.appendChild(path);
    }
    return svg;
  }

  const root = el("div", "notif");

  const button = el("button", "notif-button");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "notif-panel");
  button.setAttribute("aria-label", "Notifications");
  button.appendChild(bellIcon()); //  button.innerHTML = BELL_ICON; // fixed icon, no user data
  const count = el("span", "notif-count");
  count.hidden = true;
  button.appendChild(count);

  const panel = el("div", "notif-panel");
  panel.id = "notif-panel";
  panel.hidden = true;
  panel.tabIndex = -1; // so it can take focus when it opens
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Notifications");

  const head = el("div", "notif-head");
  const markAll = el("button", "notif-mark-all", "Mark all as read");
  markAll.type = "button";
  markAll.hidden = true;
  head.append(el("p", "notif-title", "Notifications"), markAll);

  const list = el("ul", "notif-list");
  const empty = el("p", "notif-empty", "Loading…");

  panel.append(head, list, empty);
  root.append(button);

  // The list goes at the end of <body> (not inside the header) so it always shows
  // on top of the page, even over sticky bars like "Save changes".
  document.body.appendChild(panel);

  // Put the bell on the page
  const slot =
    document.querySelector("[data-notifications]") ||
    document.querySelector(".cc-user, .nav-links, .app-links");

  if (slot) {
    // Just before Log out / Sign out (or at the end if there is none)
    const logout = slot.querySelector("#logout, #sign-out");
    slot.insertBefore(root, logout && logout.parentElement === slot ? logout : null);
  } else {
    root.classList.add("notif-floating");
    document.body.appendChild(root);
  }


  // ---------- SHOW NOTIFICATIONS ----------

  let notifications = [];
  let unreadCount = 0;

  function render(errorText) {
    count.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
    count.hidden = unreadCount === 0;
    button.setAttribute("aria-label", unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications");
    markAll.hidden = unreadCount === 0;

    list.replaceChildren();
    notifications.forEach((notification) => list.appendChild(renderItem(notification)));

    empty.textContent = errorText || "You're all caught up. New updates will show here.";
    empty.hidden = notifications.length > 0 && !errorText;
  }

  function renderItem(notification) {
    const li = el("li");
    const href = resolveLink(notification.link);

    // A link if there is a page to open, otherwise a button that just marks it read
    const item = el(href ? "a" : "button", "notif-item");
    if (href) item.href = href;
    else item.type = "button";
    item.dataset.unread = String(!notification.isRead);
    item.addEventListener("click", () => markRead(notification));

    const type = el("span", "notif-type", TYPES[notification.type] || "Update");
    type.dataset.type = notification.type;

    item.append(
      type,
      el("span", "notif-item-title", notification.title),
      el("span", "notif-message", notification.message),
      el("span", "notif-time", timeAgo(notification.createdAt))
    );

    li.appendChild(item);
    return li;
  }

  async function refresh() {
    try {
      const result = await request(`/notifications/user/${encodeURIComponent(user.id)}`);
      notifications = result.notifications;
      unreadCount = result.unreadCount;
      render();
    } catch (error) {
      render(notifications.length ? null : "Could not load notifications. Check that the backend is running.");
    }
  }


  // ---------- MARK AS READ ----------

  function markRead(notification) {
    if (notification.isRead) return;

    // Update the screen right away, then tell the server.
    notification.isRead = true;
    unreadCount = Math.max(0, unreadCount - 1);
    render();

    // keepalive: the request still finishes if the click opens another page
    fetch(`${API}/notifications/${encodeURIComponent(notification._id)}/read`, {
      method: "PATCH",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id })
    }).catch(refresh);
  }

  markAll.addEventListener("click", async () => {
    notifications.forEach((notification) => { notification.isRead = true; });
    unreadCount = 0;
    render();
    try {
      await request(`/notifications/user/${encodeURIComponent(user.id)}/read-all`, { method: "PATCH" });
    } catch (error) {
      refresh(); // put back what the server really has
    }
  });


  // ---------- OPEN AND CLOSE ----------

  // Put the list right under the bell (on small screens: full width)
  function placePanel() {
    const bell = button.getBoundingClientRect();
    panel.style.top = bell.bottom + 10 + "px";
    if (window.innerWidth <= 560) {
      panel.style.left = "12px";
      panel.style.right = "12px";
    } else {
      panel.style.left = "auto";
      panel.style.right = Math.max(12, window.innerWidth - bell.right - 8) + "px";
    }
  }

  function setOpen(open) {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      placePanel();
      panel.focus({ preventScroll: true }); // Tab now goes through the notifications
      refresh(); // always show the latest when opening
    }
  }

  window.addEventListener("resize", () => { if (!panel.hidden) placePanel(); });
  window.addEventListener("scroll", () => { if (!panel.hidden) placePanel(); }, { passive: true });

  button.addEventListener("click", () => setOpen(panel.hidden));

  // Close when clicking outside the bell...
  // (composedPath, because clicking a notification redraws the list and removes the clicked element)
  document.addEventListener("click", (event) => {
    const path = event.composedPath();
    if (!panel.hidden && !path.includes(root) && !path.includes(panel)) setOpen(false);
  });

  // ...or when pressing Escape
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      setOpen(false);
      button.focus();
    }
  });

  refresh();
  setInterval(() => {
    // Skip while the tab is hidden or the list is open (so it doesn't jump under the mouse)
    if (document.visibilityState === "visible" && panel.hidden) refresh();
  }, REFRESH_MS);
})();
