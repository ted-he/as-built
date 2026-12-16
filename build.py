#!/usr/bin/env python3
"""Builds the site: content.toml + about.md + writing/ + templates/ + site/ assets -> _site/.

Photos need no entry anywhere: every image in site/photos/ goes on the photography page.

Usage:
    python3 build.py            # build into _site/
    python3 build.py --serve    # preview at http://localhost:8000, rebuilding on every change
    python3 build.py --sample   # use the made-up posts and photos in sample/ (preview only)

Every page is templates/base.html (head, header, footer, scripts) around its own content.
The pages themselves are listed in pages(), near the bottom.

Needs Python 3.11+, and the `markdown` and `pillow` packages:
    pip install -r requirements.txt
"""

import functools
import hashlib
import html
import http.server
import io
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import tomllib
import urllib.parse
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
PHOTOS = STATIC / "photos"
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


# --- Photos ------------------------------------------------------------------

PHOTO_TYPES = {".jpg", ".jpeg", ".png", ".webp"}
PHOTO_COLUMNS = 3  # as many as .grid has in site.css
# Widths of the previews on the page: twice the widest a photo is shown, so four times the pixels.
# That is 358px in three columns, and 712px in the single column of a window up to 760px wide.
# The browser picks one by PREVIEW_SIZES and the sharpness of its screen.
PREVIEW_WIDTHS = (716, 1424)
PREVIEW_SIZES = "(max-width: 760px) calc(100vw - 48px), 358px"


@dataclass
class Photo:
    name: str  # of the published file, in /photos/
    taken: str  # "2027:01:31 18:30:00", which sorts by time; empty if the file doesn't say
    alt: str
    caption: str
    width: int
    height: int
    data: bytes  # the published JPEG
    previews: dict[int, bytes]  # width -> a smaller JPEG; only widths smaller than the photo
    contour: bytes  # PNG


def month(taken: str) -> str:
    """"July 2026". The day isn't given, as a camera's clock is easily left in another time zone."""
    return f"{date(int(taken[:4]), int(taken[5:7]), 1):%B %Y}" if taken else ""


def photo_alt(stem: str, taken: str) -> str:
    """The file name as words, or when the photo was taken if the name is only a camera's number."""
    if taken and re.match(r"_?[A-Z]{1,4}_?\d{3,}|\d{6,}", stem):
        return f"Photo taken in {month(taken)}"
    return re.sub(r"[-_\s]+", " ", stem).strip()


def camera_caption(model: str, exif: dict) -> str:
    """CAMERA · 35mm · f/2 · 1/250s, leaving out whatever the camera didn't record."""
    from PIL import ExifTags

    def number(tag) -> float:
        try:
            value = float(exif.get(tag, 0))
        except (TypeError, ValueError, ZeroDivisionError):
            return 0
        return value if 0 < value < float("inf") else 0  # a manual lens can give 0 or 0/0

    parts = [model.strip("\0 ")]
    if focal := number(ExifTags.Base.FocalLength):
        parts.append(f"{focal:.0f}mm")
    if aperture := number(ExifTags.Base.FNumber):
        parts.append(f"f/{aperture:.2g}")
    if seconds := number(ExifTags.Base.ExposureTime):
        parts.append(f"1/{1 / seconds:.0f}s" if seconds < 0.4 else f"{seconds:.3g}s")
    return " · ".join(filter(None, parts))


def drop_small(lines, size: int):
    """Black-and-white line work without the pieces that are under `size` pixels both ways."""
    from PIL import Image

    width, height = lines.size
    pixels = bytearray(lines.tobytes())
    runs = []  # each stretch of line along a row: its start and end in `pixels`
    parent = []  # joins the runs of a piece: each leads to another of them, and in the end to the first

    def first(run: int) -> int:
        while parent[run] != run:
            parent[run] = parent[parent[run]]
            run = parent[run]
        return run

    above = range(0)  # the runs of the row before
    for row in range(height):
        start = len(runs)
        near = above.start
        for match in re.finditer(rb"[^\0]+", pixels[row * width:(row + 1) * width]):
            run = len(runs)
            left, right = match.start() + row * width, match.end() + row * width
            runs.append((left, right))
            parent.append(run)
            # Runs touch if they overlap, or meet at a corner.
            while near < above.stop and runs[near][1] + width < left:
                near += 1
            touching = near
            while touching < above.stop and runs[touching][0] + width <= right:
                parent[first(run)] = first(touching)
                touching += 1
        above = range(start, len(runs))

    boxes = {}
    for run, (left, right) in enumerate(runs):
        row = left // width
        x0, y0, x1, y1 = boxes.get(first(run), (width, height, 0, 0))
        boxes[first(run)] = min(x0, left % width), min(y0, row), max(x1, right - row * width), max(y1, row + 1)
    for run, (left, right) in enumerate(runs):
        x0, y0, x1, y1 = boxes[first(run)]
        if max(x1 - x0, y1 - y0) < size:
            pixels[left:right] = bytes(right - left)
    return Image.frombytes("L", lines.size, bytes(pixels))


def contour_map(image) -> bytes:
    """A photo as a contour map, with brightness as the height: bands that are darker the lower they
    are, a line around each, and a heavier one every second, except around specks. A see-through PNG that
    site.css inks."""
    from PIL import Image, ImageChops, ImageFilter, ImageOps

    bands = 6
    speck = 120  # heavy lines smaller than this are left out; a photo is 1432 wide here
    width = PREVIEW_WIDTHS[0]
    height = round(image.height * width / image.width)
    blur = ImageFilter.GaussianBlur
    # Drawn at twice the size, then shrunk, to smooth the lines.
    grey = ImageOps.autocontrast(image.convert("L").resize((2 * width, 2 * height), Image.Resampling.LANCZOS), cutoff=1)
    soft = grey.filter(blur(6))
    # Mostly evened out, so that a dark photo still has lines all over.
    land = Image.blend(soft, ImageOps.equalize(soft), 0.75).filter(blur(3))
    band = land.point([value * bands // 256 for value in range(256)])

    def lines(levels, thickness: int, strength: int):
        edges = ImageChops.subtract(levels.filter(ImageFilter.MaxFilter(thickness)), levels)
        return edges.point([0] + [strength] * 255)

    ink = band.point([round((bands - 1 - min(value, bands - 1)) / (bands - 1) * 107) for value in range(256)])
    ink = ImageChops.lighter(ink, lines(band, 3, 170))
    heavy = lines(band.point([value // 2 for value in range(256)]), 7, 240)
    ink = ImageChops.lighter(ink, drop_small(heavy, speck))
    # 32 strengths are plenty, and make the file much smaller.
    ink = ink.resize((width, height), Image.Resampling.BOX).point([value // 8 * 8 for value in range(256)])
    file = io.BytesIO()
    Image.merge("LA", (Image.new("L", ink.size), ink)).save(file, "PNG", optimize=True)
    return file.getvalue()


@functools.cache  # so that --serve only processes a photo again when it changes
def load_photo(path: Path, modified: float) -> Photo:
    """Reads a photo's details, and makes the copies to publish, without metadata: full size and previews."""
    try:
        from PIL import ExifTags, Image, ImageOps
    except ImportError:
        sys.exit("The build needs the pillow package: pip install -r requirements.txt")
    where = f"site/photos/{path.name}"
    try:
        with Image.open(path) as original:
            tags = original.getexif()
            exif = tags.get_ifd(ExifTags.IFD.Exif)
            if tags.get_ifd(ExifTags.IFD.GPSInfo):
                print(f"Warning: {where} has GPS data. It isn't published on the site, but anyone who can see the "
                      f"repo can read it. Before committing: exiftool -gps:all= '-xmp-exif:gps*=' '{where}'")
            # Colours are only right together with their profile, so it is the one thing kept.
            profile = original.info.get("icc_profile") if original.mode != "CMYK" else None
            image = ImageOps.exif_transpose(original)
            if image.mode not in ("RGB", "L"):
                image = image.convert("RGB")
    except OSError as error:
        sys.exit(f"{where}: can't be read as an image ({error})")
    image.info.clear()  # or the JPEG comment would be saved again

    def jpeg(picture, **options) -> bytes:
        file = io.BytesIO()
        picture.save(file, "JPEG", progressive=True, icc_profile=profile, **options)
        return file.getvalue()

    previews = {
        width: jpeg(image.resize((width, round(image.height * width / image.width)), Image.Resampling.LANCZOS), quality=88)
        for width in PREVIEW_WIDTHS
        if width < image.width
    }

    taken = str(exif.get(ExifTags.Base.DateTimeOriginal, "")).strip("\0 ")
    if not re.match(r"[12]\d{3}:(0[1-9]|1[0-2]):\d\d", taken):
        taken = ""
        print(f"Warning: {where} doesn't say when it was taken, so it goes last")
    return Photo(
        name=path.name if path.suffix.lower() in (".jpg", ".jpeg") else f"{path.name}.jpg",
        taken=taken,
        alt=photo_alt(path.stem, taken),
        caption=camera_caption(str(tags.get(ExifTags.Base.Model, "")), exif),
        width=image.width,
        height=image.height,
        data=jpeg(image, quality=95, subsampling=0),
        previews=previews,
        contour=contour_map(image),
    )


def load_photos(folder: Path) -> list[Photo]:
    """Every photo, most recently taken first."""
    paths = sorted(path for path in folder.glob("*") if path.is_file() and not path.name.startswith("."))
    for path in paths:
        if path.suffix.lower() not in PHOTO_TYPES:
            sys.exit(f"site/photos/{path.name}: not a type browsers can show, so export it as a JPEG")
    photos = [load_photo(path, path.stat().st_mtime) for path in paths]
    return sorted(photos, key=lambda photo: photo.taken, reverse=True)


def photo_entry(photo: Photo) -> dict:
    """A photo as render_photography takes it, which is also how sample/content.toml lists them."""
    name = urllib.parse.quote(photo.name)
    previews = {width: f"photos/{width}/{name}" for width in photo.previews}
    if photo.width <= PREVIEW_WIDTHS[-1]:
        previews[photo.width] = f"photos/{name}"  # too small for every preview, so it is one itself
    # Browsers keep using the map they have saved for an address (see contour.js), so a map that
    # changes needs a new one.
    version = hashlib.sha256(photo.contour).hexdigest()[:10]
    return {
        "src": f"photos/{name}",
        "previews": previews,
        "contour": f"photos/contour/{urllib.parse.quote(Path(photo.name).stem)}.png?v={version}",
        "id": re.sub(r"[^A-Za-z0-9_-]+", "-", Path(photo.name).stem),  # its address: /photography/#id
        "taken": month(photo.taken),
        "alt": photo.alt,
        "caption": photo.caption,
        "width": photo.width,
        "height": photo.height,
    }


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
    # Each photo goes in whichever column is shortest so far, so that the newest are at the top.
    # On phones the columns are merged into one, and --order puts the photos back in order.
    columns = [[] for _ in range(PHOTO_COLUMNS)]
    heights = [0.0] * PHOTO_COLUMNS  # in column widths
    for i, item in enumerate(items):
        src = link(need(item, "src", "photos", i), root)
        size = ""
        if "width" in item and "height" in item:
            size = f' width="{esc(item["width"])}" height="{esc(item["height"])}"'
        caption = f"\n            <figcaption>{esc(item['caption'])}</figcaption>" if item.get("caption") else ""
        previews = {width: link(url, root) for width, url in item.get("previews", {}).items()}
        shown = next(iter(previews.values()), src)
        if previews:
            srcset = ", ".join(f"{url} {width}w" for width, url in previews.items())
            size += f' srcset="{srcset}" sizes="{PREVIEW_SIZES}"'
        taken = f' data-taken="{esc(item["taken"])}"' if item.get("taken") else ""
        contour = f' data-contour="{esc(link(item["contour"], root))}"' if item.get("contour") else ""
        # Here rather than added by contour.js, or the photo would show until that had run.
        cover = '<span class="contour loading"></span>' if contour else ""
        shortest = heights.index(min(heights))
        heights[shortest] += item.get("height", 2) / item.get("width", 3) + 0.14  # caption and gap
        columns[shortest].append(f"""          <figure class="photo" id="{esc(item.get("id", f"photo-{i + 1}"))}" style="--order: {i}">
            <a href="{src}"{taken}{contour}><img alt="{need(item, "alt", "photos", i)}" loading="lazy"{size} src="{shown}">{cover}</a>{caption}
          </figure>""")
    body = '      <div class="grid">\n' + "\n".join(
        '        <div class="photo-column">\n' + "\n".join(column) + "\n        </div>" for column in columns
    ) + "\n      </div>"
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
    photos = [] if sample else load_photos(PHOTOS)
    content["photos"] = [photo_entry(photo) for photo in photos]
    if sample:
        content |= tomllib.loads((SAMPLE / "content.toml").read_text())
        writing = SAMPLE / "writing"
    content["writing"] = load_posts(writing)

    built = pages(content)
    if OUT.exists():
        shutil.rmtree(OUT)
    # Never the original photos, which can say where they were taken: only the copies made above.
    shutil.copytree(STATIC, OUT, ignore=shutil.ignore_patterns(PHOTOS.name))
    for photo in photos:
        for folder, data in {"": photo.data, **photo.previews}.items():
            target = OUT / "photos" / str(folder) / photo.name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        contour = OUT / "photos" / "contour" / f"{Path(photo.name).stem}.png"
        contour.parent.mkdir(exist_ok=True)
        contour.write_bytes(photo.contour)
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
