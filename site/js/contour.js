// Covers each photo with its contour map, with brightness as the height, until the mouse is on it
// (see site.css). build.py draws the maps. Without a mouse there would be no way to see the photos
// under them, so there the maps are left out (by site.css, too).

(() => {
  if (!matchMedia("(hover: hover)").matches) return;

  // Like the photos, maps are only fetched when they are about to be scrolled to.
  const nearby = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target: map } of entries) {
      if (!isIntersecting) continue;
      nearby.unobserve(map);
      const image = new Image();
      image.crossOrigin = "anonymous"; // as CSS asks for masks, so that it uses this copy
      image.onload = () => {
        map.style.setProperty("--map", `url("${image.src}")`);
        // Only fades in if it was downloaded, not if the browser had it saved. Then Chrome counts 0
        // bytes, or 300 if it asked the server whether the file had changed, and Firefox may not
        // have an entry at all. Every map is far larger than 1000.
        const timing = performance.getEntriesByName(image.src).at(-1);
        map.classList.toggle("saved", !(timing?.transferSize > 1000));
        map.classList.remove("loading");
      };
      image.onerror = () => map.remove(); // better the photo than a blank
      image.src = map.parentElement.dataset.contour;
    }
  }, { rootMargin: "1000px" });

  // Each is an empty box until its image arrives, so that the photo doesn't flash up first.
  for (const map of document.querySelectorAll(".contour")) nearby.observe(map);
})();
