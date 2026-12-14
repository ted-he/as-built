#!/usr/bin/env python3
"""Builds the site: content.toml + about.md + writing/ + templates/ + site/ assets -> _site/.

Usage:
    python3 build.py            # build into _site/
    python3 build.py --serve    # preview at http://localhost:8000, rebuilding on every change
    python3 build.py --sample   # use the made-up posts and photos in sample/ (preview only)

Every page is templates/base.html (head, header, footer, scripts) around its own content.
The pages themselves are listed in pages(), near the bottom.

Needs Python 3.11+ and the `markdown` package:
    pip install -r requirements.txt
"""

import functools
import html
import http.server
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import tomllib
from dataclasses import dataclass
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parent
CONTENT = ROOT / "content.toml"
ABOUT = ROOT / "about.md"
WRITING = ROOT / "writing"
SAMPLE = ROOT / "sample"  # has its own content.toml and writing/
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "site"
OUT = ROOT / "_site"

STATEMENT_WORDS = 60  # an about.md shorter than this is set as a statement, in larger type


def esc(value) -> str:
    return html.escape(str(value), quote=True)


def need(entry: dict, key: str, section: str, index: int) -> str:
    if key not in entry:
        sys.exit(f"content.toml: [[{section}]] entry #{index + 1} is missing `{key}`")
    return esc(entry[key])


def fill(template: str, **values: str) -> str:
    """templates/<template>.html with each {{name}} replaced."""
    text = (TEMPLATES / f"{template}.html").read_text()
    return re.sub(r"{{(\w+)}}", lambda match: values[match[1]], text)


def link(url: str, root: str) -> str:
    """A link from content.toml, written relative to the home page, as seen from a page at `root`."""
    return url if re.match(r"[a-z]+:|/|#", url) else root + url


def to_html(text: str) -> str:
    """Markdown to HTML, for the about page and posts."""
    try:
        import markdown
    except ImportError:
        sys.exit("The build needs the markdown package: pip install -r requirements.txt")
    return markdown.markdown(text, extensions=["fenced_code", "tables", "footnotes", "sane_lists"])


# --- Posts -------------------------------------------------------------------

@dataclass
class Post:
    slug: str  # from the file name; the post lives at /writing/<slug>/
    title: str
    date: date
    description: str
    minutes: int
    body: str  # HTML


def load_post(path: Path) -> Post:
    """Reads one writing/<slug>.md: `key: value` lines between two --- lines, then Markdown."""
    where = f"writing/{path.name}"
    if not re.fullmatch(r"[a-z0-9-]+", path.stem):
        sys.exit(f"{where}: the file name becomes the address, so use only a-z, 0-9 and -")
    parts = re.match(r"---\s*\n(.*?)\n---\s*(?:\n(.*))?$", path.read_text(), re.DOTALL)
    if not parts:
        sys.exit(f"{where}: must start with a block like\n---\ntitle: My post\ndate: 2027-01-31\n---")
    meta = {}
    for line in filter(str.strip, parts[1].splitlines()):
        key, colon, value = line.partition(":")
        if not colon:
            sys.exit(f"{where}: expected `key: value`, found `{line}`")
        # Quotes are only removed as a pair around the whole value, so a title can end in one.
        meta[key.strip()] = re.sub(r"""^(["'])((?:(?!\1).)*)\1$""", r"\2", value.strip())
    for key in ("title", "date"):
        if not meta.get(key):
            sys.exit(f"{where}: is missing `{key}`")
    try:
        day = date.fromisoformat(meta["date"])
    except ValueError:
        sys.exit(f"{where}: date must look like 2027-01-31, not `{meta['date']}`")

    text = parts[2] or ""
    minutes = max(1, round(len(text.split()) / 200))
    return Post(path.stem, meta["title"], day, meta.get("description", ""), minutes, to_html(text))


def load_posts(folder: Path) -> list[Post]:
    """Every post, newest first."""
    posts = [load_post(path) for path in folder.glob("*.md")]
    return sorted(posts, key=lambda post: (post.date, post.slug), reverse=True)


# --- Sections ----------------------------------------------------------------

# The measured left margin, shown beside the first section of every page (see schematic.js).
MARGIN = '    <div class="margin-dim dim dim-x" aria-hidden="true"><b></b></div>'


def section(id_: str, heading: str, body: str, count: int, grid: bool = True, page: bool = False) -> str:
    """A titled band. With `page`, it is the main content of its own page rather than one of several."""
    level = "h1" if page else "h2"
    margin = MARGIN + "\n" if page else ""
    grid_dims = '\n      <div class="grid-dims" aria-hidden="true"></div>' if grid and count else ""
    return f"""  <section id="{id_}" class="band">
{margin}    <div class="wrap section">
      <span class="ann tag" data-name="section#{id_}" aria-hidden="true"></span>
      <div class="section-head">
        <{level}>{heading}</{level}>
        <span class="ann entries" aria-hidden="true">{count:02d} entries</span>
      </div>{grid_dims}
{body}
    </div>
  </section>
"""


def empty(message: str) -> str:
    return f'      <p class="empty">{message}</p>'


def render_details(items: list[dict], key: str = "details", class_: str = "details") -> str:
    """A box of labelled rows: the details beside the intro, and the about page's title block."""
    if not items:
        return ""
    cells = []
    for i, item in enumerate(items):
        text = need(item, "text", key, i)
        if item.get("link"):
            text = f'<a href="{esc(item["link"])}">{text}</a>'
        label = need(item, "label", key, i).upper()
        cells.append(f'        <div class="detail"><dt>{label}</dt><dd>{text}</dd></div>')
    return '      <dl class="' + class_ + '">\n' + "\n".join(cells) + "\n      </dl>"


def render_cards(id_: str, heading: str, items: list[dict]) -> str:
    """Card grid, used by the sections of the home page."""
    cards = []
    for i, item in enumerate(items):
        title = need(item, "title", id_, i)
        if item.get("link"):
            title = f'<a href="{esc(item["link"])}">{title}</a>'
        tags = item.get("tags") or []
        tags_html = (
            "\n          <ul class=\"tags\">" + "".join(f"<li>{esc(t)}</li>" for t in tags) + "</ul>"
            if tags else ""
        )
        cards.append(f"""        <article class="card">
          <span class="timestamp">{need(item, "timestamp", id_, i)}</span>
          <h3>{title}</h3>
          <p>{need(item, "text", id_, i)}</p>{tags_html}
        </article>""")
    body = '      <div class="grid">\n' + "\n".join(cards) + "\n      </div>"
    return section(id_, heading, body, len(items))


def render_photography(items: list[dict], root: str) -> str:
    figures = []
    for i, item in enumerate(items):
        src = link(need(item, "src", "photos", i), root)
        size = ""
        if "width" in item and "height" in item:
            size = f' width="{esc(item["width"])}" height="{esc(item["height"])}"'
        caption = f"\n          <figcaption>{esc(item['caption'])}</figcaption>" if item.get("caption") else ""
        figures.append(f"""        <figure class="photo">
          <img src="{src}" alt="{need(item, "alt", "photos", i)}" loading="lazy"{size}>{caption}
        </figure>""")
    body = '      <div class="grid">\n' + "\n".join(figures) + "\n      </div>"
    return section("photography", "Photography", body if items else empty("No photos yet."), len(items), page=True)


def render_writing(posts: list[Post], root: str) -> str:
    rows = [f"""        <li><a class="post" href="{root}writing/{post.slug}/">
          <time datetime="{post.date}">{post.date}</time><span class="title">{esc(post.title)}</span><span class="length">{post.minutes} min</span>
        </a></li>""" for post in posts]
    body = '      <ul class="posts">\n' + "\n".join(rows) + "\n      </ul>"
    return section("writing", "Writing", body if posts else empty("Nothing written yet."), len(posts), grid=False, page=True)


# --- Pages -------------------------------------------------------------------

# Card sections on the home page, top to bottom. One with no entries is left out.
HOME_SECTIONS = {"projects": "Projects", "work": "Work"}

# Pages of their own, in nav order: address -> (its list in `content`, renderer)
SUBPAGES = {
    "writing": ("writing", render_writing),
    "photography": ("photos", render_photography),
}


def pages(content: dict) -> dict[str, str]:
    """Every page of the site: output path -> HTML."""
    sections = {key: heading for key, heading in HOME_SECTIONS.items() if content.get(key)}
    subpages = {
        slug: (content.get(key, []), render)
        for slug, (key, render) in SUBPAGES.items()
        if content.get(key) or not content.get("hide_empty_pages")
    }
    name = esc(content["name"])
    commit = esc(commit_hash())

    def page(body: str, root: str, slug: str = "", heading: str = "", description: str = "") -> str:
        """Wraps `body` in the shared shell. `root` is the way from this page back to the home page,
        `slug` the nav link to mark as current."""
        links = {"home": root or "./"} | {key: f"{root}{key}/" for key in [*subpages, "about"]}
        nav = []
        for key, href in links.items():
            current = ' aria-current="page"' if key == slug else ""
            nav.append(f'        <a href="{href}"{current}>{key}</a>')
        return fill(
            "base",
            page_title=f"{esc(heading)} · {name}" if heading else name,
            title=esc(content.get("title", content["name"])),
            description=esc(description or content.get("description", "")),
            root=root,
            home=root or "./",
            nav="\n".join(nav),
            content=body,
            commit=commit,
        )

    home = fill(
        "home",
        name=name,
        lede=esc(content.get("lede", "")),
        details=render_details(content.get("details", [])),
        margin=MARGIN,
        sections="\n".join(render_cards(key, heading, content[key]) for key, heading in sections.items()),
    )
    # 404.html is served at whatever address was missing, so its links must be absolute.
    built = {
        "index.html": page(home, root="", slug="home"),
        "404.html": page(fill("404", home="/", margin=MARGIN), root="/", heading="Not found"),
    }
    for slug, (items, render) in subpages.items():
        built[f"{slug}/index.html"] = page(render(items, "../"), root="../", slug=slug, heading=slug.capitalize())
    # While there is only a little to say, the about page says it in larger type.
    about_text = ABOUT.read_text()
    prose = "prose statement" if len(about_text.split()) < STATEMENT_WORDS else "prose"
    title_block = [
        item | {"text": item["text"].replace("{commit}", commit)}
        for item in content.get("title_block", [])
        if item.get("text")
    ]
    about = fill(
        "about",
        margin=MARGIN,
        prose=prose,
        body=to_html(about_text),
        title_block=render_details(title_block, "title_block", "details title-block"),
    )
    built["about/index.html"] = page(about, root="../", slug="about", heading="About")
    for post in content["writing"]:
        body = fill(
            "post",
            slug=post.slug,
            title=esc(post.title),
            date=str(post.date),
            minutes=str(post.minutes),
            margin=MARGIN,
            body=post.body,
        )
        built[f"writing/{post.slug}/index.html"] = page(
            body, root="../../", slug="writing", heading=post.title, description=post.description
        )
    return built


# --- Build -------------------------------------------------------------------

def commit_hash() -> str:
    if sha := os.environ.get("GITHUB_SHA"):
        return sha[:7]
    try:
        return subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "dev"


def build(sample: bool = False) -> None:
    content = tomllib.loads(CONTENT.read_text())
    writing = WRITING
    if sample:
        content |= tomllib.loads((SAMPLE / "content.toml").read_text())
        writing = SAMPLE / "writing"
    content["writing"] = load_posts(writing)

    built = pages(content)
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(STATIC, OUT)
    # Anything next to the posts that isn't a post is a file they use, such as images.
    if writing.exists():
        shutil.copytree(writing, OUT / "writing", ignore=shutil.ignore_patterns("*.md", "README.txt", ".*"), dirs_exist_ok=True)
    for path, text in built.items():
        target = OUT / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)
    print(f"Built {OUT.relative_to(ROOT)}/: {', '.join(built)}{' (with sample content)' if sample else ''}")


def sources() -> dict[Path, float]:
    """Every file a build reads, with when it last changed."""
    folders = [STATIC, TEMPLATES, WRITING, SAMPLE]
    files = [CONTENT, ABOUT, *(path for folder in folders for path in folder.rglob("*"))]
    return {path: path.stat().st_mtime for path in files if path.is_file()}


def watch(sample: bool) -> None:
    """Rebuilds whenever a source file changes. A mistake in one is reported, not fatal."""
    seen = sources()
    while True:
        time.sleep(0.5)
        try:
            now = sources()
            if now == seen:
                continue
            seen = now
            build(sample)
        except (SystemExit, Exception) as error:
            print(f"Not rebuilt: {error}")


def serve(sample: bool) -> None:
    class Handler(http.server.SimpleHTTPRequestHandler):
        def end_headers(self) -> None:
            self.send_header("Cache-Control", "no-cache")  # always check for a newer version
            super().end_headers()

    threading.Thread(target=watch, args=(sample,), daemon=True).start()
    handler = functools.partial(Handler, directory=OUT)
    with http.server.ThreadingHTTPServer(("localhost", 8000), handler) as server:
        print("Serving at http://localhost:8000, rebuilding when files change (Ctrl+C to stop)")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    use_sample = "--sample" in sys.argv
    build(use_sample)
    if "--serve" in sys.argv:
        serve(use_sample)
