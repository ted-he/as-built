// Fills the footer status line from the browser's own record of this page load.

(() => {
  const commit = document.getElementById("commit");
  if (commit && !commit.dataset.commit.startsWith("__")) commit.textContent = commit.dataset.commit;

  function report() {
    const [navigation] = performance.getEntriesByType("navigation");
    const resources = performance.getEntriesByType("resource");
    if (!navigation) return;

    // transferSize is 0 for responses served from the browser cache.
    const bytes = [navigation, ...resources].reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
    document.getElementById("transfer").textContent = (bytes / 1024).toFixed(1);
    document.getElementById("requests").textContent = 1 + resources.length;
    document.getElementById("load").textContent = Math.round(navigation.loadEventEnd || performance.now());
  }

  // loadEventEnd is only set after every load handler has returned, so wait one task.
  if (document.readyState === "complete") setTimeout(report);
  else addEventListener("load", () => setTimeout(report));
})();
