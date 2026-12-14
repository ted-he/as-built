// Footer theme toggle: cycles auto → light → dark. "auto" follows the system setting.
// The choice is saved in localStorage; an inline script in <head> applies it before first paint.

(() => {
  const control = document.getElementById("theme-control");
  const button = document.getElementById("theme-toggle");
  if (!control || !button) return;

  const order = ["auto", "light", "dark"];
  const root = document.documentElement;

  function show(theme) {
    button.textContent = theme;
    button.setAttribute("aria-label", `Colour theme: ${theme}. Change theme`);
  }

  button.addEventListener("click", () => {
    const current = root.dataset.theme || "auto";
    const next = order[(order.indexOf(current) + 1) % order.length];
    if (next === "auto") delete root.dataset.theme;
    else root.dataset.theme = next;
    try {
      if (next === "auto") localStorage.removeItem("theme");
      else localStorage.setItem("theme", next);
    } catch {}
    show(next);
  });

  show(root.dataset.theme || "auto");
  control.hidden = false;
})();
