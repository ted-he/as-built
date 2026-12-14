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
      if (!row.offsetWidth) continue; // hidden on touch screens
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

  // How much further down a .centred section starts than the footer is tall, so that CSS can
  // make up the difference. An open waterfall makes the footer the taller one: then it is none.
  function centreOnPage() {
    const section = document.querySelector(".centred");
    if (!section) return;
    const page = document.body.getBoundingClientRect();
    const above = section.querySelector(".wrap").getBoundingClientRect().top - page.top;
    const below = page.bottom - section.nextElementSibling.getBoundingClientRect().top;
    section.style.setProperty("--lead", `${Math.max(0, above - below)}px`);
  }

  // Gaps stretch to fill a tall window, so their sizes have to be measured.
  function labelGaps() {
    for (const band of document.querySelectorAll(".band + .band")) {
      const gap = band.getBoundingClientRect().top - band.previousElementSibling.getBoundingClientRect().bottom;
      band.style.setProperty("--gap", px(gap));
      band.style.setProperty("--gap-height", `${gap}px`);
    }
    for (const space of document.querySelectorAll(".space")) {
      const { height } = space.getBoundingClientRect();
      space.style.setProperty("--size", px(height)); // not --gap, which its least height is made from
      space.style.visibility = height < 32 ? "hidden" : ""; // too small to hold its number
    }
  }

  function update() {
    measureLines();
    labelTags();
    labelGrids();
    labelMargin();
    centreOnPage();
    labelGaps();
  }

  let pending = false;
  const scheduleUpdate = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; update(); });
  };

  update();
  // Watch each band as well as the page: in a tall window the gaps absorb a band's change
  // in height, so the page itself stays the same size.
  const resized = new ResizeObserver(scheduleUpdate);
  addEventListener("resize", scheduleUpdate); // also fires on zoom
  for (const element of [document.body, ...document.querySelectorAll(".band")]) resized.observe(element);
  document.fonts?.ready.then(scheduleUpdate);
})();
