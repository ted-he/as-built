// Fills in the schematic labels from the live layout, and keeps them current on resize.
// Gap and padding labels are pure CSS (see schematic.css); this handles what CSS can't measure.

(() => {
  const px = (value) => Math.round(value);

  // The real width of a 1px line, and a matching arm length, in whole screen pixels.
  function measureLines() {
    const ratio = window.devicePixelRatio;
    const line = Math.max(1, Math.floor(ratio + 0.01));
    const root = document.documentElement.style;
    root.setProperty("--line", `${line / ratio}px`);
    root.setProperty("--arm", `${Math.round(4 * ratio) / ratio}px`);
  }

  function labelTags() {
    for (const tag of document.querySelectorAll(".tag[data-name]")) {
      const box = tag.parentElement.getBoundingClientRect();
      tag.textContent = `${tag.dataset.name} · ${px(box.width)} × ${px(box.height)}`;
    }
  }

  // One dimension over each column of a grid. The row of them is laid out by the same CSS as the
  // grid itself, so only the numbers need measuring.
  function labelGrids() {
    for (const row of document.querySelectorAll(".grid-dims")) {
      const style = getComputedStyle(row);
      const columns = style.gridTemplateColumns.split(" ").map(parseFloat);
      const cells = columns.map((width) => {
        const cell = document.createElement("span");
        cell.className = "dim dim-x";
        cell.dataset.gap = px(parseFloat(style.columnGap));
        cell.append(document.createElement("b"));
        cell.firstChild.textContent = px(width);
        return cell;
      });
      row.replaceChildren(...cells);
    }
  }

  function labelMargin() {
    const dimension = document.querySelector(".margin-dim");
    const column = dimension?.parentElement.querySelector(".wrap");
    if (!column) return;
    const margin = px(column.getBoundingClientRect().left);
    dimension.style.width = `${margin}px`;
    dimension.classList.toggle("short", margin < 48);
    dimension.firstElementChild.textContent = margin;
  }

  // The gap above the footer stretches to fill a tall window, so its size has to be measured.
  function labelLastGap() {
    const last = document.querySelector(".stack")?.lastElementChild;
    const previous = last?.previousElementSibling;
    if (!previous) return;
    const gap = last.getBoundingClientRect().top - previous.getBoundingClientRect().bottom;
    last.style.setProperty("--gap", px(gap));
    last.style.setProperty("--gap-height", `${gap}px`);
  }

  function update() {
    measureLines();
    labelTags();
    labelGrids();
    labelMargin();
    labelLastGap();
  }

  let pending = false;
  const scheduleUpdate = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; update(); });
  };

  update();
  // Watch each band as well as the page: in a tall window the last gap absorbs a band's change
  // in height, so the page itself stays the same size.
  const resized = new ResizeObserver(scheduleUpdate);
  addEventListener("resize", scheduleUpdate); // also fires on zoom
  for (const element of [document.body, ...document.querySelectorAll(".band")]) resized.observe(element);
  document.fonts?.ready.then(scheduleUpdate);
})();
