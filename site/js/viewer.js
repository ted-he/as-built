// Photo viewer: opens a photo over the page as a sheet of its own, with a title block. It shows
// the preview at once, and fetches the full-size file only when that would look sharper: on
// zooming in, or when the window has more pixels than the preview.
// The open photo is in the address (#DSC00278), so it can be linked to and the back button
// closes it. Without this script the links go to the image files.

(() => {
  const figures = [...document.querySelectorAll(".photo[id]")];
  if (!figures.length || !window.HTMLDialogElement) return;

  const photos = figures.map((figure) => {
    const link = figure.querySelector("a");
    const thumb = link.querySelector("img");
    // The largest preview is last. A photo smaller than that is in the list itself.
    const [preview, width] = thumb.srcset ? thumb.srcset.split(", ").pop().split(" ") : [link.href, "0w"];
    const caption = figure.querySelector("figcaption")?.textContent.split(" · ") ?? [];
    const setting = (pattern) => caption.find((part) => pattern.test(part)) ?? "";
    const settings = { focal: setting(/^[\d.]+mm$/), aperture: setting(/^f\/[\d.]+$/), shutter: setting(/^[\d./]+s$/) };
    return {
      id: figure.id,
      order: Number(figure.style.getPropertyValue("--order")),
      link, thumb,
      full: link.href,
      preview: new URL(preview, document.baseURI).href,
      previewWidth: parseInt(width) || Infinity,
      width: Number(thumb.getAttribute("width")),
      height: Number(thumb.getAttribute("height")),
      camera: caption.find((part) => !Object.values(settings).includes(part)) ?? "",
      ...settings,
      taken: link.dataset.taken ?? "",
    };
  }).sort((a, b) => a.order - b.order);

  const dialog = document.createElement("dialog");
  dialog.className = "viewer";
  dialog.setAttribute("aria-label", "Photo");
  dialog.innerHTML = `
    <div class="viewer-view"><img alt="" draggable="false"></div>
    <div class="viewer-side">
      <div class="viewer-controls">
        <button type="button" class="text-button" data-do="previous">previous</button>
        <button type="button" class="text-button" data-do="next">next</button>
        <button type="button" class="text-button" data-do="close">close</button>
      </div>
      <dl class="details title-block">
        <div class="detail sheet"><dt>SHEET</dt><dd></dd></div>
        <div class="detail taken"><dt>TAKEN</dt><dd></dd></div>
        <div class="detail camera"><dt>CAMERA</dt><dd></dd></div>
        <div class="detail focal"><dt>FOCAL LENGTH</dt><dd></dd></div>
        <div class="detail aperture"><dt>APERTURE</dt><dd></dd></div>
        <div class="detail shutter"><dt>SHUTTER</dt><dd></dd></div>
        <div class="detail size"><dt>SIZE</dt><dd></dd></div>
        <div class="detail showing"><dt>SHOWING</dt><dd></dd></div>
        <div class="detail"><dt>SCALE</dt><dd><button type="button" class="text-button" data-do="zoom"></button></dd></div>
      </dl>
    </div>
    <div class="viewer-marks" aria-hidden="true"></div>`;
  document.body.append(dialog);
  const view = dialog.querySelector(".viewer-view");
  const image = view.querySelector("img");
  const button = (name) => dialog.querySelector(`[data-do="${name}"]`);

  function write(name, text) {
    const row = dialog.querySelector(`.detail.${name}`);
    row.lastElementChild.textContent = text;
    row.hidden = !text;
  }

  let photo = null;
  let zoomed = false;
  let centre = { x: 0.5, y: 0.5 }; // the point of the photo in the middle of the view, 0 to 1
  let loading = null; // AbortController of the full-size download
  let blob = ""; // its address once it has arrived

  // --- Size and position ---

  const actual = () => 1 / devicePixelRatio; // 1:1 is one pixel of the photo to one of the screen
  const fitted = () => Math.min(view.clientWidth / photo.width, view.clientHeight / photo.height, actual());

  function place() {
    if (!photo) return;
    const scale = zoomed ? actual() : fitted();
    const position = (length, room, at) => {
      if (length <= room) return (room - length) / 2;
      return Math.min(0, Math.max(room - length, room / 2 - at * length));
    };
    const width = photo.width * scale;
    const height = photo.height * scale;
    const x = position(width, view.clientWidth, centre.x);
    const y = position(height, view.clientHeight, centre.y);
    // Where the edges stopped it, so that dragging back responds at once.
    centre = { x: (view.clientWidth / 2 - x) / width, y: (view.clientHeight / 2 - y) / height };
    image.style.width = `${width}px`;
    image.style.height = `${height}px`;
    image.style.transform = `translate(${x}px, ${y}px)`;

    const ratio = actual() / scale;
    const zoom = button("zoom");
    zoom.textContent = `1:${ratio < 9.95 ? Number(ratio.toFixed(1)) : Math.round(ratio)}`;
    zoom.setAttribute("aria-label", `Scale ${zoom.textContent}. ${zoomed ? "Fit to window" : "Show at 1:1"}`);
    zoom.disabled = !zoomed && ratio < 1.01;
    view.classList.toggle("can-zoom", !zoomed && !zoom.disabled);
    // A little stretching of the preview can't be seen, and isn't worth several MB.
    if (zoomed || width * devicePixelRatio > photo.previewWidth * 1.15) loadFull();
  }

  function zoom(event) {
    if (button("zoom").disabled) return;
    centre = { x: 0.5, y: 0.5 };
    if (!zoomed && event) {
      // Keep what was clicked under the cursor.
      const box = image.getBoundingClientRect();
      const frame = view.getBoundingClientRect();
      const scale = actual();
      const along = (at, start, length) => Math.min(1, Math.max(0, (at - start) / length));
      centre = {
        x: along(event.clientX, box.left, box.width) + (frame.left + frame.width / 2 - event.clientX) / (photo.width * scale),
        y: along(event.clientY, box.top, box.height) + (frame.top + frame.height / 2 - event.clientY) / (photo.height * scale),
      };
    }
    zoomed = !zoomed;
    place();
  }

  function pan(x, y) {
    centre.x -= x / image.offsetWidth;
    centre.y -= y / image.offsetHeight;
    place();
  }

  // --- Loading ---

  // Swaps in a sharper version once it is ready to be drawn, unless another photo is open by then.
  async function sharpen(src, of) {
    const next = new Image();
    next.src = src;
    await next.decode();
    if (photo !== of) return false;
    image.src = src;
    return true;
  }

  async function loadFull() {
    if (loading || photo.previewWidth >= photo.width) return;
    const of = photo;
    const { signal } = loading = new AbortController();
    const mb = (bytes) => (bytes / 1e6).toFixed(1);
    write("showing", "loading full size");
    try {
      const response = await fetch(of.full, { signal });
      if (!response.ok) throw new Error(response.status);
      const total = Number(response.headers.get("Content-Length"));
      const reader = response.body.getReader();
      const parts = [];
      let received = 0;
      for (let part; !(part = await reader.read()).done;) {
        parts.push(part.value);
        received += part.value.length;
        write("showing", `loading ${mb(received)}${total ? ` / ${mb(total)}` : ""} MB`);
      }
      if (signal.aborted) return;
      blob = URL.createObjectURL(new Blob(parts, { type: "image/jpeg" }));
      if (await sharpen(blob, of)) write("showing", `full size, ${mb(received)} MB`);
    } catch {
      if (!signal.aborted) write("showing", "preview (full size didn't load)");
    }
  }

  function unload() {
    loading?.abort();
    loading = null;
    if (blob) URL.revokeObjectURL(blob);
    blob = "";
  }

  // --- Opening, closing and moving between photos ---

  function show(next) {
    if (next === photo) return;
    unload();
    photo = next;
    zoomed = false;
    centre = { x: 0.5, y: 0.5 };
    const index = photos.indexOf(photo);
    image.alt = photo.thumb.alt;
    // What the page has already loaded, if anything, then the largest preview.
    if (photo.thumb.complete && photo.thumb.currentSrc) image.src = photo.thumb.currentSrc;
    else image.removeAttribute("src");
    const of = photo;
    sharpen(photo.preview, photo).then((shown) => {
      if (shown && blob) sharpen(blob, of); // the full size got there first
    }).catch(() => {});
    write("sheet", `${index + 1} of ${photos.length}`);
    for (const row of ["taken", "camera", "focal", "aperture", "shutter"]) write(row, photo[row]);
    write("size", `${photo.width} × ${photo.height}`);
    write("showing", photo.previewWidth >= photo.width ? "full size" : "preview");
    button("previous").disabled = index === 0;
    button("next").disabled = index === photos.length - 1;
    if (!dialog.open) dialog.showModal();
    place();
    for (const near of [photos[index + 1], photos[index - 1]]) if (near) new Image().src = near.preview;
  }

  function turn(direction) {
    const next = photos[photos.indexOf(photo) + direction];
    if (!next) return;
    history.replaceState(history.state, "", `#${next.id}`);
    show(next);
  }

  // Opens or closes to match the address.
  function follow() {
    const next = photos.find(({ id }) => `#${id}` === location.hash);
    if (next) show(next);
    else if (dialog.open) dialog.close();
  }

  dialog.addEventListener("close", () => {
    const { link, id } = photo;
    unload();
    photo = null;
    image.removeAttribute("src");
    link.focus(); // also brings it into view
    if (location.hash !== `#${id}`) return; // closed by the back button
    if (history.state?.viewer) history.back();
    else history.replaceState(null, "", location.pathname + location.search);
  });

  for (const item of photos) {
    item.link.addEventListener("click", (event) => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.pushState({ viewer: true }, "", `#${item.id}`);
      show(item);
    });
  }
  addEventListener("popstate", follow);
  new ResizeObserver(place).observe(view);

  // --- Controls ---

  const actions = {
    previous: () => turn(-1),
    next: () => turn(1),
    close: () => dialog.close(),
    zoom: () => zoom(),
  };
  dialog.addEventListener("click", (event) => {
    const control = event.target.closest("[data-do]");
    if (control) actions[control.dataset.do]();
  });

  // Before nav.js, whose keys would scroll or leave the page underneath.
  addEventListener("keydown", (event) => {
    if (!dialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if ("hjkl".includes(event.key)) event.stopImmediatePropagation();
    if (event.key === "ArrowLeft" || event.key === "h") turn(-1);
    if (event.key === "ArrowRight" || event.key === "l") turn(1);
  }, { capture: true });

  // Click to zoom in or out, drag to move around, and swipe to the next photo when not zoomed in.
  let press = null;
  view.addEventListener("pointerdown", (event) => {
    if (event.button || !event.isPrimary) return;
    event.target.setPointerCapture(event.pointerId); // not the view, or the photo would lose its hover
    press = { startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
  });
  view.addEventListener("pointermove", (event) => {
    if (!press || !event.isPrimary) return;
    if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > 5) press.moved = true;
    if (!press.moved) return;
    if (zoomed) pan(event.clientX - press.x, event.clientY - press.y);
    press.x = event.clientX;
    press.y = event.clientY;
  });
  view.addEventListener("pointerup", (event) => {
    if (!press || !event.isPrimary) return;
    const { moved, startX } = press;
    press = null;
    const across = event.clientX - startX;
    if (!moved) zoom(event);
    else if (!zoomed && Math.abs(across) > 50) turn(across < 0 ? 1 : -1);
  });
  view.addEventListener("pointercancel", () => { press = null; });
  view.addEventListener("wheel", (event) => {
    if (event.ctrlKey || !zoomed) return;
    event.preventDefault();
    pan(-event.deltaX, -event.deltaY);
  }, { passive: false });

  follow();
})();
