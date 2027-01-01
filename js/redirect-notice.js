/* Issue #242: "page moved" banner on syi.app.
   Arrives via ?from=<old-host> on the CF redirect (old-domain-redirect worker).
   Shows EN + PL text at large size, never auto-hides. The dismissed flag is
   stored only when the user presses the close button, so elderly users have
   unlimited reading time. The from parameter is stripped from the URL. */
(function () {
  var params = new URLSearchParams(location.search);
  var from = params.get("from");
  if (!from) return;
  params.delete("from");
  var qs = params.toString();
  history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);

  // Show only for migration arrivals from the old domain. Any other source
  // (e.g. parking.syi.app alias redirect) gets marker stripped, no banner.
  if (from !== "piotereks.top") return;

  try {
    if (localStorage.getItem("syi-redirect-notice-dismissed") === "1") return;
  } catch (e) { /* private mode: still show banner */ }

  var box = document.createElement("div");
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Page moved notice / Informacja o przeniesieniu strony");
  box.style.cssText =
    "position:fixed;top:0;left:0;right:0;z-index:9999;background:#111827;color:#ffffff;" +
    "padding:16px 20px;font-size:18px;line-height:1.5;font-family:system-ui,sans-serif;" +
    "box-shadow:0 2px 8px rgba(0,0,0,.4)";

  var en = document.createElement("p");
  en.style.cssText = "margin:0 0 6px";
  en.textContent =
    "This page has moved: you were redirected from " + from +
    " to syi.app. Please update your bookmark.";

  var pl = document.createElement("p");
  pl.style.cssText = "margin:0 0 12px";
  pl.textContent =
    "Ta strona została przeniesiona: przekierowano Cię z " + from +
    " na syi.app. Zaktualizuj swoją zakładkę.";

  var btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Understood / Rozumiem";
  btn.style.cssText =
    "font-size:18px;min-height:48px;padding:10px 22px;cursor:pointer;" +
    "background:#fbbf24;color:#111827;border:0;border-radius:6px;font-weight:600";
  btn.addEventListener("click", function () {
    try { localStorage.setItem("syi-redirect-notice-dismissed", "1"); } catch (e) {}
    box.remove();
  });

  box.appendChild(en);
  box.appendChild(pl);
  box.appendChild(btn);
  document.body.prepend(box);
})();
