// Fills the footer status line from the browser's own record of this page load.

(() => {
  const commit = document.getElementById("commit");
  if (commit && !commit.dataset.commit.startsWith("__")) commit.textContent = commit.dataset.commit;

  function report() {
    const [navigation] = performance.getEntriesByType("navigation");
    if (!navigation) return;
    const loaded = navigation.loadEventEnd || performance.now();
    const resources = performance.getEntriesByType("resource").filter((entry) => belongs(entry, loaded));

    // waterfall.js draws the same files that are counted here.
    window.pageLoad = [navigation, ...resources];

    // transferSize is 0 for responses served from the browser cache.
    const bytes = [navigation, ...resources].reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
    document.getElementById("transfer").textContent = (bytes / 1024).toFixed(1);

    // Share of the page's bytes that didn't have to be downloaded. A file came from the cache if
    // less was transferred than its size: nothing at all, or only a "not modified" reply.
    const entries = [navigation, ...resources];
    const total = entries.reduce((sum, entry) => sum + entry.encodedBodySize, 0);
    const cached = entries
      .filter((entry) => entry.transferSize < entry.encodedBodySize)
      .reduce((sum, entry) => sum + entry.encodedBodySize, 0);
    document.getElementById("cached").textContent = total ? Math.round((cached / total) * 100) : 0;

    document.getElementById("requests").textContent = 1 + resources.length;
    document.getElementById("load").textContent = Math.round(loaded);
    document.dispatchEvent(new Event("pageloadchange"));
  }

  // Photos and their maps don't hold up the load event, so they can arrive after it. Those asked
  // for straight away are part of opening the page. Ones that come with scrolling or the viewer
  // aren't, and nor are the pages that nav.js fetches ahead.
  function belongs(entry, loaded) {
    if (entry.name.startsWith("blob:")) return false; // a map that contour.js has already fetched
    const image = entry.initiatorType === "img" || entry.name.includes("/photos/contour/");
    return entry.startTime <= loaded || (image && entry.startTime <= loaded + 500);
  }

  function start() {
    report();
    const [navigation] = performance.getEntriesByType("navigation");
    if (!navigation) return;
    new PerformanceObserver((list) => {
      if (list.getEntries().some((entry) => belongs(entry, navigation.loadEventEnd))) report();
    }).observe({ type: "resource" });
  }

  // loadEventEnd is only set after every load handler has returned, so wait one task.
  if (document.readyState === "complete") setTimeout(start);
  else addEventListener("load", () => setTimeout(start));
})();
