// Fills in the schematic labels from the live layout, and keeps them current on resize.
// Gap and padding labels are pure CSS (see schematic.css); this handles what CSS can't measure.

(() => {
  const px = (value) => Math.round(value);

  function labelTags() {
    for (const tag of document.querySelectorAll(".tag[data-name]")) {
      const box = tag.parentElement.getBoundingClientRect();
      tag.textContent = `${tag.dataset.name} · ${px(box.width)} × ${px(box.height)}`;
    }
  }

  function labelGrids() {
    for (const note of document.querySelectorAll("[data-grid-note]")) {
      const grid = note.nextElementSibling;
      const firstItem = grid?.firstElementChild;
      if (!firstItem) continue;
      const style = getComputedStyle(grid);
      const columnCount = style.gridTemplateColumns.split(" ").length;
      const itemWidth = px(firstItem.getBoundingClientRect().width);
      const gap = px(parseFloat(style.columnGap));
      const padding = px(parseFloat(getComputedStyle(firstItem).paddingTop));
      const parts = [`grid · ${columnCount} × ${itemWidth}`, `gap ${gap}`];
      if (padding > 0) parts.push(`padding ${padding}`);
      note.textContent = parts.join(" · ");
    }
  }

  function labelMargin() {
    const dimension = document.querySelector(".margin-dim");
    const column = dimension?.parentElement.querySelector(".wrap");
    if (!column) return;
    const margin = px(column.getBoundingClientRect().left);
    dimension.style.width = `${margin}px`;
    dimension.querySelector(".label").textContent = margin;
  }

  function labelCounts() {
    for (const counter of document.querySelectorAll("[data-count]")) {
      const count = document.querySelectorAll(counter.dataset.count).length;
      counter.textContent = `${String(count).padStart(2, "0")} entries`;
    }
  }

  function update() {
    labelTags();
    labelGrids();
    labelMargin();
  }

  let pending = false;
  const scheduleUpdate = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; update(); });
  };

  labelCounts();
  update();
  new ResizeObserver(scheduleUpdate).observe(document.body);
  document.fonts?.ready.then(scheduleUpdate);
})();
