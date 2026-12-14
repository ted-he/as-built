// Getting around. j and k scroll down and up, h and l go to the previous and next page in the
// nav, and the nav's pages are fetched ahead of time so that moving to one doesn't wait.

(() => {
  const step = 90; // px per press; holding the key repeats it
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.documentElement;

  // Each press moves the goal, and the page glides toward it, so holding a key scrolls evenly.
  let goal = null;
  let at = 0;

  function glide() {
    const left = goal - at;
    at = Math.abs(left) < 1 ? goal : at + left * 0.25;
    scrollTo({ top: at, behavior: "instant" });
    if (at === goal) goal = null;
    else requestAnimationFrame(glide);
  }

  function scroll(distance) {
    const idle = goal === null;
    if (idle) at = scrollY;
    goal = Math.min(Math.max((idle ? at : goal) + distance, 0), root.scrollHeight - root.clientHeight);
    if (reduced.matches) at = goal;
    if (idle) glide();
  }

  // Scrolling any other way takes over.
  for (const type of ["wheel", "touchstart", "pointerdown"]) {
    addEventListener(type, () => { if (goal !== null) goal = at; }, { passive: true });
  }

  function turn(direction) {
    const links = [...document.querySelectorAll(".nav a")];
    const current = links.findIndex((link) => link.hasAttribute("aria-current"));
    links[current + direction]?.click(); // nothing past either end
  }

  const actions = {
    j: () => scroll(step),
    k: () => scroll(-step),
    h: () => turn(-1),
    l: () => turn(1),
  };

  addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (event.repeat && (event.key === "h" || event.key === "l")) return; // one page per press
    if (Object.hasOwn(actions, event.key)) actions[event.key]();
  });

  // Only once this page is done, so it neither competes with it nor counts in its stats.
  function fetchAhead() {
    for (const link of document.querySelectorAll(".nav a:not([aria-current])")) {
      const hint = document.createElement("link");
      hint.rel = "prefetch";
      hint.href = link.href;
      document.head.append(hint);
    }
  }
  if (document.readyState === "complete") setTimeout(fetchAhead, 100);
  else addEventListener("load", () => setTimeout(fetchAhead, 100));
})();
