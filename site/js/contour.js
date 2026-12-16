// Covers each photo with its contour map, with brightness as the height, until the mouse is on it
// (see site.css). build.py draws the maps. Without a mouse there would be no way to see the photos
// under them, so there the maps are left out (by site.css, too).

(() => {
  if (!matchMedia("(hover: hover)").matches) return;

  async function load(map) {
    const url = new URL(map.parentElement.dataset.contour, location.href).href;
    try {
      // A saved copy is used without asking the server whether the file has changed: build.py
      // gives a map a new address when it does.
      const response = await fetch(url, { cache: "force-cache" });
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      const image = new Image();
      image.src = URL.createObjectURL(await response.blob());
      await image.decode(); // so that it is ready to be drawn
      // Only fades in if it was downloaded. If it was saved, the browser counts no bytes or has
      // no entry for it. Every map is far larger than 1000.
      const timing = performance.getEntriesByName(url).at(-1);
      map.classList.toggle("saved", !(timing?.transferSize > 1000));
      map.style.setProperty("--map", `url("${image.src}")`);
      map.classList.remove("loading");
    } catch {
      map.remove(); // better the photo than a blank
    }
  }

  // Like the photos, maps are only fetched when they are about to be scrolled to.
  const nearby = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target: map } of entries) {
      if (!isIntersecting) continue;
      nearby.unobserve(map);
      load(map);
    }
  }, { rootMargin: "1000px" });

  // Each is an empty box until its image arrives, so that the photo doesn't flash up first.
  for (const map of document.querySelectorAll(".contour")) nearby.observe(map);
})();
