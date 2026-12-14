// Hover inspector: outlines the content under the cursor and labels it with its name and size.
// Only real content is listed here, never wrappers or the schematic overlay itself.

(() => {
  const content = [
    ".site-name", ".nav a",
    ".hero h1", ".lede", ".detail", ".detail a",
    ".section-head h1", ".section-head h2", ".post-head .count", ".empty",
    ".card", ".card-meta span", ".card h3", ".card p", ".tags li",
    ".photo img", ".photo figcaption",
    ".post",
    "#about .prose > *", // but not in posts, where a box would follow you as you read
    ".status",
  ].join(", ");

  // Not highlighted themselves, but distances are measured to them: boxes from the inside, and
  // rows that hold several things from the outside.
  const containers = ".details, .wrap";
  const rows = ".section-head, .card-meta";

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

  let target = null;

  // The nearest edge on each side of `rect`, looking straight out from (x, y): that of other
  // content, or the inside of whatever contains the target.
  function neighbours(rect, x, y, upX) {
    const near = { left: -Infinity, right: Infinity, up: -Infinity, down: Infinity };
    const measured = { up: false, down: false };
    for (const other of document.querySelectorAll(`${content}, ${containers}, ${rows}, .grid-dims`)) {
      if (other === target || target.contains(other)) continue;
      const r = other.getBoundingClientRect();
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
      if (r.left <= upX && upX <= r.right && r.bottom <= rect.top + 1 && r.bottom > near.up) {
        near.up = r.bottom;
        measured.up = other.matches(".grid-dims");
      }
      if (r.left <= x && x <= r.right && r.top >= rect.bottom - 1 && r.top < near.down) {
        near.down = r.top;
        measured.down = other.matches(".grid-dims");
      }
    }
    // A grid's own dimensions are in the way: leave that side to them.
    if (measured.up) near.up = rect.top;
    if (measured.down) near.down = rect.bottom;
    return near;
  }

  function drawDistances(rect) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    // The name label sits on the top left, so the upward one keeps clear of it.
    const tag = label.getBoundingClientRect();
    const upX = x > tag.left - 12 && x < tag.right + 12 ? tag.right + 12 : x;
    const near = neighbours(rect, x, y, upX);
    const distance = {
      left: rect.left - near.left,
      right: near.right - rect.right,
      up: upX < rect.right ? rect.top - near.up : 0,
      down: near.down - rect.bottom,
    };
    for (const [side, dim] of Object.entries(dims)) {
      const length = distance[side];
      dim.hidden = !(length >= 4 && length < Infinity);
      if (dim.hidden) continue;
      const across = side === "left" || side === "right";
      dim.style.setProperty(across ? "width" : "height", `${length}px`);
      dim.classList.toggle("short", length < (across ? 48 : 32));
      dim.firstChild.textContent = Math.round(length);
      // From the box's own corner, less its border, with the line itself on the midpoint.
      const from = { left: -length, right: rect.width, up: -length, down: rect.height }[side];
      const middle = { left: rect.height / 2, right: rect.height / 2, up: upX - rect.left, down: rect.width / 2 }[side];
      dim.style.setProperty(across ? "left" : "top", `calc(${from}px - var(--line))`);
      dim.style.setProperty(across ? "top" : "left", `calc(${middle}px - var(--line) - var(--arm))`);
    }
  }

  function draw() {
    if (!target) return;
    const rect = target.getBoundingClientRect();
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

  // Follows the cursor immediately; CSS fades the box in and out when it appears or leaves.
  function inspect(next) {
    if (next === target) return;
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
