// Over photos, which can be any colour, the cursor is drawn here instead of by the browser, so
// that each part of it can be black or white, whichever stands out from what is under it (the
// colours are in site.css). Everywhere else it is the ordinary cursor from tokens.css.

(() => {
  if (!document.querySelector(".photo") || !CSS.supports("(backdrop-filter: invert(1)) or (-webkit-backdrop-filter: invert(1))")) return;

  const cursor = document.createElement("div");
  cursor.className = "photo-cursor";
  cursor.setAttribute("aria-hidden", "true");
  document.body.append(cursor);
  const root = document.documentElement;
  let last = null; // where the mouse is in the window

  function update() {
    const photo = last && document.elementFromPoint(last.x, last.y)?.closest(".photo img, .viewer-view img");
    root.classList.toggle("on-photo", Boolean(photo));
    if (!photo) return;
    // Nothing on the page can be drawn over an open dialog, except what is inside it.
    const home = photo.closest("dialog") ?? document.body;
    if (cursor.parentElement !== home) home.append(cursor);
    cursor.classList.toggle("link", Boolean(photo.closest("a"))); // in the viewer, CSS follows .can-zoom
    cursor.style.transform = `translate(${Math.round(last.x) - 15}px, ${Math.round(last.y) - 15}px)`;
  }

  // pointerover also fires when something new appears under a mouse that isn't moving.
  for (const type of ["pointermove", "pointerover", "pointerup"]) {
    addEventListener(type, (event) => {
      last = event.pointerType === "touch" ? null : { x: event.clientX, y: event.clientY };
      update();
    });
  }
  root.addEventListener("pointerleave", () => { last = null; update(); });
  addEventListener("scroll", update, { passive: true });
})();
