// Page load waterfall: one row per file this page loaded, drawn from the browser's own timings.
// Opened from the request count in the footer, and only built when opened.

(() => {
  const toggle = document.getElementById("waterfall-toggle");
  const chart = document.getElementById("waterfall");
  if (!toggle || !chart) return;

  const ms = (value) => (value < 10 ? value.toFixed(1) : String(Math.round(value)));

  function make(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function fileName(entry) {
    const path = decodeURIComponent(new URL(entry.name).pathname);
    const file = path.split("/").pop() || "index.html";
    if (path.includes("/photos/contour/")) return file.replace(/\.png$/, " map");
    return file.replace(/^ibm-plex-|-latin|-normal/g, ""); // the fonts' names are too long to show
  }

  // A round step (1, 2 or 5 × a power of ten) that gives at most `most` intervals.
  function axisStep(range, most) {
    const power = 10 ** Math.floor(Math.log10(range / most));
    return [1, 2, 5, 10].map((n) => n * power).find((step) => range / step <= most);
  }

  function row(entry, at) {
    const start = entry.startTime;
    const answered = Math.max(entry.responseStart, start); // first byte back from the server
    const end = Math.max(entry.responseEnd, answered);
    const cached = entry.transferSize < entry.encodedBodySize; // same rule as "% cached"

    const item = make("li", cached ? "wf-row wf-cached" : "wf-row");
    const track = make("span", "wf-track");
    const bar = make("span", "wf-bar");
    bar.style.left = at(start);
    bar.style.width = at(end - start);
    if (!cached) {
      const wait = make("span", "wf-wait");
      wait.style.width = `${((answered - start) / (end - start || 1)) * 100}%`;
      bar.append(wait, make("span", "wf-load"));
    }
    track.append(bar);

    const timing = cached
      ? `from ${ms(start)} ms, took ${ms(end - start)} ms`
      : `from ${ms(start)} ms, waited ${ms(answered - start)}, downloaded ${ms(end - answered)}`;
    const size = cached ? "cached" : `${(entry.encodedBodySize / 1024).toFixed(1)} kB`;
    item.append(make("span", "wf-file", fileName(entry)), track, make("span", "wf-size", size), make("span", "wf-tip", timing));
    return item;
  }

  function draw() {
    const entries = window.pageLoad;
    if (!entries) return;

    const paints = performance.getEntriesByType("paint");
    const paint = paints.find((entry) => entry.name === "first-paint") || paints[0];
    const marks = [["loaded", entries[0].loadEventEnd]];
    if (paint) marks.push(["first paint", paint.startTime]);
    const images = entries.filter((entry) => entry.initiatorType === "img" || entry.name.includes("/photos/contour/")).map((entry) => entry.responseEnd);
    if (images.length) marks.push(["images", Math.max(...images)]);
    marks.sort((a, b) => a[1] - b[1]); // earlier ones are labelled higher, so no line crosses a label
    const range = Math.max(1, ...entries.map((entry) => entry.responseEnd), ...marks.map(([, time]) => time));
    const at = (time) => `${(time / range) * 100}%`;

    const plot = make("div", "wf-plot");
    plot.setAttribute("aria-hidden", "true");
    const step = axisStep(range, chart.clientWidth < 600 ? 3 : 8);
    for (let i = 0; i * step <= range; i++) {
      const tick = make("div", "wf-tick");
      tick.style.left = at(i * step);
      tick.append(make("span", "", i ? `${+(i * step).toPrecision(3)} ms` : "0"));
      plot.append(tick);
    }
    for (const [i, [name, time]] of marks.entries()) {
      const mark = make("div", "wf-mark");
      mark.style.setProperty("--below", marks.length - 1 - i); // how many labels are under this one
      mark.style.left = at(time);
      mark.append(make("span", "", `${name} ${Math.round(time)} ms`));
      plot.append(mark);
    }

    const rows = make("ol", "wf-rows");
    const inOrder = [...entries].sort((a, b) => a.startTime - b.startTime);
    rows.append(...inOrder.map((entry) => row(entry, at)));

    const legend = make("p", "wf-legend");
    for (const [key, text] of [["wait", "waiting"], ["load", "downloading"], ["cached", "cached"]]) {
      const entry = make("span", "", text);
      entry.prepend(make("i", `wf-key-${key}`));
      legend.append(entry);
    }

    const body = make("div", "wf-body");
    body.style.setProperty("--marks", marks.length);
    body.append(plot, rows);
    chart.replaceChildren(legend, body);
  }

  // An image that was still on its way when the chart was opened
  document.addEventListener("pageloadchange", () => { if (!chart.hidden) draw(); });

  toggle.addEventListener("click", () => {
    const open = chart.hidden;
    chart.hidden = !open;
    if (open) draw();
    toggle.setAttribute("aria-expanded", String(open));
    if (open) chart.scrollIntoView({ block: "nearest" });
  });
})();
