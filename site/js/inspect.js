// Hover inspector: outlines the content under the cursor and labels it with its name and size.
// Only real content is listed here, never wrappers or the schematic overlay itself.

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

  function draw() {
    if (!target) return;
    const rect = bounds(target);
    const origin = layer.getBoundingClientRect();
    box.style.left = `${rect.left - origin.left}px`;
    box.style.top = `${rect.top - origin.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;

    const name = target.localName + (target.classList.length ? `.${target.classList[0]}` : "");
    label.textContent = `${name} · ${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    // Line the label up with the box's right edge where it would run off the page.
    label.classList.toggle("flip", rect.left + label.offsetWidth > document.documentElement.clientWidth);
    drawDistances(rect);
  }

  const resized = new ResizeObserver(draw);

  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // There is one box, so when it moves on to something else a copy stays behind to fade out.
  function leaveCopy() {
    if (still.matches) return;
    const copy = box.cloneNode(true);
    copy.classList.remove("on");
    layer.prepend(copy); // under the box
    copy.animate({ opacity: [1, 0] }, { duration: 120, easing: "ease" }).finished.finally(() => copy.remove());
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
})();
