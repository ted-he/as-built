// Fills the footer status line from the browser's own record of this page load.

(() => {
  const commit = document.getElementById("commit");
  if (commit && !commit.dataset.commit.startsWith("__")) commit.textContent = commit.dataset.commit;

  function report() {
    const [navigation] = performance.getEntriesByType("navigation");
    const resources = performance.getEntriesByType("resource");
    if (!navigation) return;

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
    document.getElementById("load").textContent = Math.round(navigation.loadEventEnd || performance.now());
  }

  // loadEventEnd is only set after every load handler has returned, so wait one task.
  if (document.readyState === "complete") setTimeout(report);
  else addEventListener("load", () => setTimeout(report));
})();
