---
title: A sample post with every kind of formatting in it
date: 2027-03-14
description: Shows how each piece of Markdown looks.
---

This is a made-up post for checking the design. A normal paragraph can hold **bold text**, *italic text*, `inline code` and [a link](https://example.com). Paragraphs are separated by a blank line, and lines stop at a comfortable reading width instead of running across the whole page.

A second paragraph, to show the spacing between two of them. It also has a footnote.[^1]

## A heading

- A list item
- Another one, long enough to wrap onto a second line so that the indentation of the wrapped line can be checked too
    - A list inside the list, indented by four spaces
- The last one

1. First
2. Second
3. Third

### A smaller heading

```cpp
// Code keeps its spacing, and long lines scroll instead of wrapping.
int main(int argc, char** argv) {
    std::cout << "this is a deliberately long line, so there is something to scroll sideways on a phone" << std::endl;
    return 0;
}
```

> A quote looks like this.
>
> It can have more than one paragraph.

| Option | Cost | Notes |
|---|---|---|
| First | 10 | A table, for comparing things |
| Second | 250 | Keep these small on phones |

![A plain green rectangle](sample.svg)

---

That line above is a divider. This is the end.

[^1]: Footnotes are collected at the bottom.
