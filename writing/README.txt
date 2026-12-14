Posts live here, one Markdown file each. The file name is the address:
writing/my-first-post.md becomes /writing/my-first-post/

Start each file like this, then write:

---
title: My first post
date: 2027-01-31
description: One sentence for search engines (optional).
---

Everything after the second --- is the post. sample/writing/everything.md shows all the
formatting there is, and `python3 build.py --sample --serve` shows how it looks.

Images: put them in a folder named after the post, writing/my-first-post/photo.jpg, and
use them as ![What it shows](photo.jpg).

Two things to remember: leave a blank line before a list, and indent lists inside lists
by four spaces.
