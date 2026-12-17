// Hover inspector: outlines the content under the cursor and labels it with its name and size.
// Only real content is listed here, never wrappers or the schematic overlay itself.
// Dragging draws a selection box, as in CAD software, which does the same to everything in it.

(() => {
  const content = [
    ".site-name", ".nav a",
    ".hero h1", ".lede", ".detail", ".detail a",
    ".section-head h1", ".section-head h2", ".post-head .count", ".empty",
    ".card", ".timestamp", ".card h3", ".card p", ".tags li",
    ".photo img", ".photo figcaption",
    ".post",
    "#about .prose > *", // but not in posts, where a box would follow you as you read
    ".status",
    ".viewer-view img", ".viewer-controls button", ".detail button",
  ].join(", ");

  // Not highlighted themselves, but distances are measured to them: boxes from the inside, and
  // rows that hold several things from the outside.
  const containers = ".details, .wrap, .viewer-view, .viewer-side";
  const rows = ".section-head";
  const overlay = ".grid-dims, .space"; // dimensions that are there already

  const layer = document.createElement("div");
  layer.className = "inspect-layer";
  layer.setAttribute("aria-hidden", "true");
  const box = document.createElement("div");
  box.className = "inspect ann";
  const label = document.createElement("span");
  label.className = "inspect-label";
  box.append(label);

  // Distances to the neighbours: one dimension per side.
  const dims = Object.fromEntries(["left", "right", "up", "down"].map((side) => {
    const dim = document.createElement("span");
    dim.className = side === "left" || side === "right" ? "dim dim-x" : "dim dim-y";
    dim.append(document.createElement("b"));
    box.append(dim);
    return [side, dim];
  }));
  layer.append(box);
  document.body.append(layer);

  const stub = 6; // px of line that must be left on each side of a number
  const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  let target = null;

  // Where something is, or the part of it in view: a photo that is zoomed in reaches past its frame.
  function bounds(element) {
    const rect = element.getBoundingClientRect();
    const frame = element.parentElement.closest(".viewer-view")?.getBoundingClientRect();
    if (!frame) return rect;
    const left = Math.max(rect.left, frame.left);
    const top = Math.max(rect.top, frame.top);
    return new DOMRect(left, top, Math.min(rect.right, frame.right) - left, Math.min(rect.bottom, frame.bottom) - top);
  }

  // The nearest edge on each side of `rect`, looking straight out from (x, y): that of other
  // content, or the inside of whatever contains the target.
  function neighbours(rect, x, y) {
    const near = { left: -Infinity, right: Infinity, up: -Infinity, down: Infinity };
    const measured = { up: false, down: false };
    const sheet = target.closest("dialog") ?? document; // not what an open dialog is covering
    for (const other of sheet.querySelectorAll(`${content}, ${containers}, ${rows}, ${overlay}`)) {
      if (other === target || target.contains(other)) continue;
      const r = bounds(other);
      if (!r.width || !r.height) continue;
      if (other.contains(target)) {
        if (other.matches(rows)) continue;
        // Its inside starts after its border, which clientLeft and clientTop give the width of.
        near.left = Math.max(near.left, r.left + other.clientLeft);
        near.right = Math.min(near.right, r.right - other.clientLeft);
        near.up = Math.max(near.up, r.top + other.clientTop);
        near.down = Math.min(near.down, r.bottom - other.clientTop);
        continue;
      }
      if (r.top <= y && y <= r.bottom) {
        if (r.right <= rect.left + 1) near.left = Math.max(near.left, r.right);
        if (r.left >= rect.right - 1) near.right = Math.min(near.right, r.left);
      }
      if (r.left <= x && x <= r.right && r.bottom <= rect.top + 1 && r.bottom > near.up) {
        near.up = r.bottom;
        measured.up = other.matches(overlay);
      }
      if (r.left <= x && x <= r.right && r.top >= rect.bottom - 1 && r.top < near.down) {
        near.down = r.top;
        measured.down = other.matches(overlay);
      }
    }
    // The overlay already measures that side: leave it alone.
    if (measured.up) near.up = rect.top;
    if (measured.down) near.down = rect.bottom;
    return near;
  }

  // A distance is left out where its number wouldn't fit inside the line, or where the two of
  // them would run into the name label.
  function drawDistances(rect) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const near = neighbours(rect, x, y);
    const tag = label.getBoundingClientRect();
    const distance = {
      left: rect.left - near.left,
      right: near.right - rect.right,
      up: rect.top - near.up,
      down: near.down - rect.bottom,
    };
    for (const [side, dim] of Object.entries(dims)) {
      const length = distance[side];
      dim.hidden = !(length > 0 && length < Infinity);
      if (dim.hidden) continue;
      const across = side === "left" || side === "right";
      const number = dim.firstChild;
      number.textContent = Math.round(length);
      const room = length - 2 * stub;
      if ((across ? number.offsetWidth : number.offsetHeight) > room) {
        dim.hidden = true;
        continue;
      }
      dim.style.setProperty(across ? "width" : "height", `${length}px`);
      // From the box's own corner, less its border, with the line itself on the midpoint.
      const from = { left: -length, right: rect.width, up: -length, down: rect.height }[side];
      const middle = across ? rect.height / 2 : rect.width / 2;
      dim.style.setProperty(across ? "left" : "top", `calc(${from}px - var(--line))`);
      dim.style.setProperty(across ? "top" : "left", `calc(${middle}px - var(--line) - var(--arm))`);
      dim.hidden = [dim, number].some((part) => overlaps(part.getBoundingClientRect(), tag));
    }
  }

  function place(element, rect) {
    const origin = layer.getBoundingClientRect();
    element.style.left = `${rect.left - origin.left}px`;
    element.style.top = `${rect.top - origin.top}px`;
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
  }

  function write(label, element, rect) {
    const name = element.localName + (element.classList.length ? `.${element.classList[0]}` : "");
    label.textContent = `${name} · ${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    // Line the label up with the box's right edge where it would run off the page.
    label.classList.toggle("flip", rect.left + label.offsetWidth > document.documentElement.clientWidth);
  }

  function draw() {
    if (!target) return;
    const rect = bounds(target);
    place(box, rect);
    write(label, target, rect);
    drawDistances(rect);
  }

  const resized = new ResizeObserver(draw);

  const still = matchMedia("(prefers-reduced-motion: reduce)");

  function fadeAway(element) {
    if (still.matches) return element.remove();
    element.classList.remove("on");
    element.animate({ opacity: [1, 0] }, { duration: 120, easing: "ease" }).finished.finally(() => element.remove());
  }

  // There is one box, so when it moves on to something else a copy stays behind to fade out.
  function leaveCopy() {
    const copy = box.cloneNode(true);
    layer.prepend(copy); // under the box
    fadeAway(copy);
  }

  // Follows the cursor immediately. The last thing always fades out: here when the cursor goes
  // on to something else, and in CSS when it goes nowhere in particular.
  function inspect(next) {
    if (next === target) return;
    // Nothing on the page can be drawn over an open dialog, except what is inside it.
    const home = next?.closest("dialog") ?? document.body;
    if (next && layer.parentElement !== home) home.append(layer);
    else if (target && next) leaveCopy();
    resized.disconnect();
    target = next;
    box.classList.toggle("on", Boolean(target));
    if (!target) return;
    draw();
    resized.observe(target);
  }

  document.addEventListener("pointerover", (event) => {
    inspect(event.pointerType === "touch" ? null : event.target.closest(content));
  });
  document.documentElement.addEventListener("pointerleave", () => inspect(null));
  addEventListener("resize", draw);

  // --- Selection box ---
  // Dragged to the right it selects what is entirely inside it, and to the left (dashed)
  // whatever it touches. Either way, the sections it touches show their detail, as they do when
  // the cursor is in them. Text is selected by double- or triple-clicking it, or with Shift, and
  // a click that doesn't move is still a click. In the photo viewer it
  // only selects what is in the viewer, and starts anywhere but on the photo, where dragging
  // moves it.

  const root = document.documentElement;
  const bands = [...document.querySelectorAll(".stack > .band")];
  const picked = new Map(); // selected element -> its box
  let drag = null; // from pressing the button: where, in the page, and the box once it has moved

  // A selected photo is uncovered, as it is under the cursor (see .contour in site.css).
  const photo = ".photo img, .viewer-view img";
  const uncover = (element, on) => element.closest(".photo a")?.classList.toggle("uncovered", on);

  function pick(elements) {
    for (const [element, outline] of picked) {
      if (elements.has(element)) continue;
      picked.delete(element);
      uncover(element, false);
      fadeAway(outline);
    }
    for (const [element, rect] of elements) {
      if (picked.has(element)) continue;
      const outline = document.createElement("div");
      outline.className = "inspect ann picked on";
      outline.classList.toggle("clear", element.matches(photo));
      const name = document.createElement("span");
      name.className = "inspect-label";
      outline.append(name);
      drag.box.before(outline);
      place(outline, rect);
      write(name, element, rect);
      picked.set(element, outline);
      uncover(element, true);
    }
    // Only the outermost are named, and only where the name doesn't cover another one or anything
    // else that is selected.
    const named = [];
    const boxes = new Map([...picked].map(([element, outline]) => [element, outline.getBoundingClientRect()]));
    for (const [element, { firstChild: name }] of picked) {
      // Less the pixel along each edge, as it sits on its own box's edge, and so on the edge of
      // one beside it in a row
      const { x, y, width, height } = name.getBoundingClientRect();
      const rect = new DOMRect(x + 1, y + 1, width - 2, height - 2);
      const inside = [...picked.keys()].some((other) => other !== element && other.contains(element));
      const covers = [...boxes].some(([other, box]) => other !== element && overlaps(rect, box));
      const hidden = inside || covers || named.some((other) => overlaps(rect, other));
      name.classList.toggle("unnamed", hidden);
      if (!hidden) named.push(rect);
    }
  }

  // Where the cursor would be in a section: its column, and the gap above it, if it has one.
  function reach(band) {
    const column = band.querySelector(":scope > .wrap").getBoundingClientRect();
    const top = band.previousElementSibling?.getBoundingClientRect().bottom ?? column.top;
    return new DOMRect(column.left, top, column.width, column.bottom - top);
  }

  function select() {
    if (!drag?.box) return;
    const origin = layer.getBoundingClientRect(); // moves as the page scrolls
    const from = { x: drag.x + origin.left, y: drag.y + origin.top };
    const left = Math.min(from.x, drag.toX);
    const top = Math.min(from.y, drag.toY);
    const area = new DOMRect(left, top, Math.abs(drag.toX - from.x), Math.abs(drag.toY - from.y));
    const touching = drag.toX < from.x;
    place(drag.box, area);
    drag.box.classList.toggle("touching", touching);

    const elements = new Map();
    for (const element of drag.home.querySelectorAll(content)) {
      if (drag.home === document.body && element.closest("dialog")) continue;
      const r = bounds(element);
      if (!r.width || !r.height) continue;
      const inside = r.left >= area.left && r.right <= area.right && r.top >= area.top && r.bottom <= area.bottom;
      if (inside || (touching && overlaps(r, area))) elements.set(element, r);
    }
    const lit = bands.map((band) => drag.home === document.body && overlaps(reach(band), area));
    bands.forEach((band, i) => band.classList.toggle("lit", lit[i]));
    const same = elements.size === picked.size && [...elements.keys()].every((element) => picked.has(element));
    if (!same) pick(elements);

    // The fill leaves out selected photos, which are there to be seen in their own colours.
    const holes = [...elements].filter(([element]) => element.matches(photo)).map(([, r]) =>
      `M${r.left - area.left} ${r.top - area.top}h${r.width}v${r.height}h${-r.width}z`);
    drag.box.style.setProperty("--fill", `path(evenodd, "M0 0h${area.width}v${area.height}h${-area.width}z${holes.join("")}")`);
  }

  function release() {
    if (drag?.box) {
      for (const outline of [drag.box, ...picked.values()]) fadeAway(outline);
      for (const element of picked.keys()) uncover(element, false);
      picked.clear();
      root.classList.remove("selecting");
      for (const band of bands) band.classList.remove("lit");
      // The click that follows isn't meant for what is under the cursor.
      const swallow = (event) => { event.preventDefault(); event.stopPropagation(); };
      addEventListener("click", swallow, { capture: true });
      setTimeout(() => removeEventListener("click", swallow, { capture: true }));
    }
    drag = null;
  }

  addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.clientX >= root.clientWidth || event.clientY >= root.clientHeight) return; // a scrollbar
    // In the viewer dragging moves the photo, and posts are there to be read and quoted.
    if (event.target.closest(".viewer-view, .prose:not(#about *)")) return;
    const home = event.target.closest("dialog") ?? document.body;
    if (home === document.body && document.querySelector("dialog[open]")) return; // behind it
    if (layer.parentElement !== home) home.append(layer);
    const origin = layer.getBoundingClientRect();
    drag = { home, x: event.clientX - origin.left, y: event.clientY - origin.top, startX: event.clientX, startY: event.clientY, box: null };
  });
  // Text that a drag starts on is selected as usual until the box appears, and then not. Nor is
  // a link or photo dragged out of the page.
  document.addEventListener("dragstart", (event) => { if (drag) event.preventDefault(); });
  const unselect = () => getSelection().removeAllRanges();
  document.addEventListener("selectionchange", () => { if (drag?.box && !getSelection().isCollapsed) unselect(); });
  addEventListener("pointermove", (event) => {
    if (!drag) return;
    if (!(event.buttons & 1)) return release(); // let go of where the page couldn't tell
    if (!drag.box) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 5) return;
      // Carries on outside the window, and nothing is hovered. Not the page under an open viewer,
      // which can't have it.
      (drag.home === document.body ? root : drag.home).setPointerCapture(event.pointerId);
      inspect(null);
      unselect();
      root.classList.add("selecting");
      if (layer.parentElement !== drag.home) drag.home.append(layer);
      drag.box = document.createElement("div");
      drag.box.className = "marquee";
      layer.append(drag.box);
    }
    drag.toX = event.clientX;
    drag.toY = event.clientY;
    select();
  });
  addEventListener("scroll", select, { passive: true });
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
  // Escape lets go of the box, without also closing the viewer.
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !drag?.box) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    release();
  }, { capture: true });
})();
