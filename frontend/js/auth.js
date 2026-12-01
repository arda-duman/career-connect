/*
  Career Connect: sign-in session helpers for every signed-in page.
  Load it in <head>, before the page's own scripts.

  The server knows who is signed in from a session cookie (the page can't read it).
  The user saved in localStorage / sessionStorage is only used to show the name
  and the right menu.

  This file does two things:
    1. Log out / Sign out also ends the session on the server.
    2. If the server answers 401 (not signed in, or the session is over),
       forget the saved user and go to the sign-in page.
*/
(function () {
  const LOGIN_PAGE = "/frontend/pages/auth/login.html";

  function forgetUser() {
    try {
      localStorage.removeItem("user");
      sessionStorage.removeItem("currentUser");
    } catch (error) {
      // storage blocked: nothing to forget
    }
  }

  // 1. Log out: tell the server. keepalive lets the request finish
  // even though the link is already opening the sign-in page.
  document.addEventListener("click", (event) => {
    const link = event.target.closest && event.target.closest("#logout, #sign-out");
    if (!link) return;
    forgetUser();
    fetch("/logout", { method: "POST", keepalive: true }).catch(() => {});
  });

  // 2. A 401 from our own server sends the user back to sign in.
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (input, options) {
    const response = await originalFetch(input, options);
    const url = new URL(typeof input === "string" ? input : input.url, window.location.href);
    if (response.status === 401 && url.origin === window.location.origin) {
      forgetUser();
      window.location.replace(LOGIN_PAGE);
    }
    return response;
  };
})();
