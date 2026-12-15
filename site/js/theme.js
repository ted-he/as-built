// Footer theme toggle: switches between light and dark. Until the visitor picks one, the page
// follows the system setting, and the button names whichever theme that gives.
// The choice is saved in localStorage; an inline script in <head> applies it before first paint.

(() => {
  const control = document.getElementById("theme-control");
  const button = document.getElementById("theme-toggle");
  if (!control || !button) return;

  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const current = () => root.dataset.theme || (system.matches ? "dark" : "light");

  function show() {
    const theme = current();
    button.textContent = theme;
    button.setAttribute("aria-label", `Colour theme: ${theme}. Switch to ${theme === "dark" ? "light" : "dark"}`);
  }

  button.addEventListener("click", () => {
    const next = current() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    show();
  });

  system.addEventListener("change", show); // only matters while no theme has been picked
  show();
  control.hidden = false;
})();
