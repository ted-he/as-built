// Easter egg: ↑ ↑ ↓ ↓ ← → ← → B A Enter shows every section's schematic detail at once, as
// if the cursor were over all of them, until the code is entered again. The choice is saved
// in localStorage; an inline script in <head> applies it before first paint.

(() => {
  const code = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight",
    "ArrowLeft", "ArrowRight", "b", "a", "Enter"];
  const root = document.documentElement;
  let matched = 0;

  addEventListener("keydown", (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // A wrong key may still be the start of the code, as a second ↑ after ↑ ↑ is.
    matched = key === code[matched] ? matched + 1 : key === code[0] ? (matched === 2 ? 2 : 1) : 0;
    if (matched < code.length) return;
    matched = 0;
    const on = !("schematic" in root.dataset);
    if (on) root.dataset.schematic = "";
    else delete root.dataset.schematic;
    try {
      if (on) localStorage.setItem("schematic", "on");
      else localStorage.removeItem("schematic");
    } catch {}
  });
})();
