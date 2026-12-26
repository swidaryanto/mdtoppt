import "./setup.js";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { sampleMarkdown } from "../config.js";
import { buildSlides } from "../markdown.js";

function words(count, prefix) {
  return Array.from({ length: count }, (_, index) => `${prefix}${index}`).join(" ");
}

function fatTable(rows) {
  const cell = Array.from({ length: 12 }, (_, index) => `cell${index}`).join(" ");
  const lines = ["| Col | Detail |", "| --- | --- |"];
  for (let index = 0; index < rows; index += 1) {
    lines.push(`| r${index} | ${cell} |`);
  }
  return `## Results\n\n${lines.join("\n")}`;
}

describe("slide separators", () => {
  test("splits on a --- line with blank lines around it", () => {
    const slides = buildSlides("# One\n\n---\n\n# Two\n");

    assert.deepEqual(
      slides.map((slide) => slide.title),
      ["One", "Two"],
    );
    assert.deepEqual(
      slides.map((slide) => slide.content),
      ["# One", "# Two"],
    );
  });

  test("treats CRLF the same as LF", () => {
    const slides = buildSlides("# One\r\n\r\n---\r\n\r\n# Two\r\n");

    assert.equal(slides.length, 2);
    assert.equal(slides[1].content, "# Two");
  });

  test("splits when --- is indented or has trailing spaces", () => {
    const indented = buildSlides("# One\n\n  ---\n\n# Two");
    const padded = buildSlides("# One\n\n---   \n\n# Two");

    assert.equal(indented.length, 2);
    assert.equal(padded.length, 2);
  });

  test("does not split when either neighboring line has content", () => {
    const tight = buildSlides("# One\n---\n# Two");
    const blankAfterOnly = buildSlides("# One\n---\n\n# Two");
    const blankBeforeOnly = buildSlides("# One\n\n---\n# Two");
    const leadingTight = buildSlides("---\n# Only");

    for (const slides of [tight, blankAfterOnly, blankBeforeOnly, leadingTight]) {
      assert.equal(slides.length, 1);
    }
    assert.equal(tight[0].html, "<h1>One</h1><hr /><h1>Two</h1>");
    assert.equal(leadingTight[0].html, "<hr /><h1>Only</h1>");
  });

  test("keeps ***, ___, and ---- inside one slide as horizontal rules", () => {
    const slides = buildSlides("# One\n\n***\n\n___\n\n----\n\n# Two");

    assert.equal(slides.length, 1);
    assert.equal(slides[0].html, "<h1>One</h1><hr /><hr /><hr /><h1>Two</h1>");
    assert.deepEqual(
      slides[0].blocks.filter((block) => block.type === "paragraph").map((block) => block.text),
      ["***", "___", "----"],
    );
  });

  test("drops empty slides created by leading, trailing, and repeated separators", () => {
    assert.equal(buildSlides("").length, 0);
    assert.equal(buildSlides(" \n\n").length, 0);
    assert.equal(buildSlides("---").length, 0);
    assert.equal(buildSlides("---\n\n---").length, 0);

    const slides = buildSlides("# A\n\n---\n\n---\n\n# B\n\n---\n");
    assert.deepEqual(
      slides.map((slide) => slide.content),
      ["# A", "# B"],
    );
  });

  test("does not split on --- inside a fenced code block", () => {
    const slides = buildSlides("```js\nconst rule = \"---\";\n\n---\n\nstill code\n```\n\n---\n\n# After");

    assert.equal(slides.length, 2);
    assert.equal(slides[0].blocks[0].type, "code");
    assert.equal(slides[0].blocks[0].language, "js");
    assert.match(slides[0].blocks[0].text, /still code/);
    assert.equal(slides[1].title, "After");
  });

  test("an unclosed code fence swallows later separators", () => {
    const slides = buildSlides("```\ncode\n\n---\n\n# After");

    assert.equal(slides.length, 1);
    assert.equal(slides[0].blocks.length, 1);
    assert.equal(slides[0].blocks[0].type, "code");
    assert.match(slides[0].blocks[0].text, /# After/);
    assert.equal(slides[0].title, "After");
  });

  test("does not split on --- inside a tilde fence", () => {
    const slides = buildSlides("~~~js\nconst rule = \"---\";\n\n---\n\nstill code\n~~~\n\n---\n\n# After");

    assert.equal(slides.length, 2);
    assert.equal(slides[0].blocks[0].type, "code");
    assert.equal(slides[0].blocks[0].language, "js");
    assert.match(slides[0].blocks[0].text, /still code/);
    assert.equal(slides[0].html, "<pre><code class=\"language-js\">const rule = \"---\";\n\n---\n\nstill code</code></pre>");
    assert.equal(slides[1].title, "After");
  });

  test("an unclosed tilde fence swallows later separators", () => {
    const slides = buildSlides("~~~\ncode\n\n---\n\n# After");

    assert.equal(slides.length, 1);
    assert.equal(slides[0].blocks.length, 1);
    assert.equal(slides[0].blocks[0].type, "code");
    assert.match(slides[0].blocks[0].text, /# After/);
    assert.equal(slides[0].title, "After");
  });

  test("keeps a nested opposite fence inside the outer code block", () => {
    const [slide] = buildSlides("```\n~~~\ninner\n~~~\n```");

    assert.equal(slide.blocks.length, 1);
    assert.equal(slide.blocks[0].type, "code");
    assert.equal(slide.blocks[0].text, "~~~\ninner\n~~~");
    assert.equal(slide.html, "<pre><code>~~~\ninner\n~~~</code></pre>");
  });
});

describe("speaker notes", () => {
  test("extracts notes and keeps them off the slide surface", () => {
    const [slide] = buildSlides("# Title\n\nVisible body\n\n:::notes\nSay this.\nAnd that.\n:::");

    assert.equal(slide.notes, "Say this.\nAnd that.");
    assert.equal(slide.content, "# Title\n\nVisible body");
    assert.equal(slide.html, "<h1>Title</h1><p>Visible body</p>");
    assert.equal(JSON.stringify(slide.blocks).includes("Say this"), false);
  });

  test("reads a notes block that comes before the slide body", () => {
    const [slide] = buildSlides(":::notes\nOpen with this.\n:::\n\n# Title");

    assert.equal(slide.notes, "Open with this.");
    assert.equal(slide.content, "# Title");
  });

  test("keeps a --- inside notes from splitting the deck", () => {
    const slides = buildSlides("# Title\n\n:::notes\ntalk\n\n---\n\nmore notes\n:::\n\n---\n\n# Next");

    assert.equal(slides.length, 2);
    assert.equal(slides[0].notes, "talk\n\n---\n\nmore notes");
    assert.equal(slides[0].content, "# Title");
    assert.equal(slides[1].title, "Next");
    assert.equal(slides[1].notes, "");
  });

  test("normalizes CRLF inside a notes block", () => {
    const [slide] = buildSlides("# Title\r\n\r\n:::notes\r\nLine one\r\n:::");

    assert.equal(slide.notes, "Line one");
    assert.equal(slide.content, "# Title");
  });

  test("keeps a notes-only slide", () => {
    const [slide] = buildSlides(":::notes\nOnly notes\n:::");

    assert.equal(slide.notes, "Only notes");
    assert.equal(slide.content, "");
    assert.equal(slide.html, "");
    assert.equal(slide.title, "Slide 1");
  });

  test("joins every notes block on a slide in order", () => {
    const [slide] = buildSlides("# Title\n\nBody\n\n:::notes\nFirst.\n:::\n\nMore\n\n:::notes\nSecond.\n:::");

    assert.equal(slide.notes, "First.\nSecond.");
    assert.equal(slide.content.includes("First."), false);
    assert.equal(slide.content.includes("Second."), false);
    assert.equal(slide.html.includes("First."), false);
    assert.equal(slide.html.includes("Second."), false);
    assert.match(slide.content, /More/);
    assert.match(slide.html, /More/);
  });

  test("closes a notes block when ::: has trailing spaces", () => {
    const [slide] = buildSlides("# Title\n\n:::notes\nSay this.\n::: \n\nBody after");

    assert.equal(slide.notes, "Say this.");
    assert.equal(slide.content.includes("Say this."), false);
    assert.equal(slide.html.includes("Say this."), false);
    assert.match(slide.content, /Body after/);
    assert.match(slide.html, /Body after/);
  });

  test("leaves a notes example inside a code fence in the slide body", () => {
    const [slide] = buildSlides("# Demo\n\n```\n:::notes\nexample\n:::\n```");

    assert.equal(slide.notes, "");
    assert.equal(slide.blocks[1].type, "code");
    assert.equal(slide.blocks[1].text, ":::notes\nexample\n:::");
    assert.equal(slide.content.includes("example"), true);
    assert.equal(slide.html, "<h1>Demo</h1><pre><code>:::notes\nexample\n:::</code></pre>");
  });

  test("closes a notes block when ::: has trailing tabs", () => {
    const [slide] = buildSlides("# Title\n\n:::notes\nTabbed.\n:::\t");

    assert.equal(slide.notes, "Tabbed.");
    assert.equal(slide.content, "# Title");
    assert.equal(slide.html, "<h1>Title</h1>");
  });

  test("joins three notes blocks in source order", () => {
    const [slide] = buildSlides(
      "# Title\n\n:::notes\nOne.\n:::\n\nKeep\n\n:::notes\nTwo.\nStill two.\n:::\n\nMiddle\n\n:::notes\nThree.\n:::",
    );

    assert.equal(slide.notes, "One.\nTwo.\nStill two.\nThree.");
    assert.match(slide.content, /Keep[\s\S]*Middle/);
    assert.equal(slide.content.includes("One."), false);
    assert.equal(slide.content.includes("Still two."), false);
    assert.equal(slide.content.includes("Three."), false);
    assert.match(slide.html, /Keep/);
    assert.match(slide.html, /Middle/);
    assert.equal(slide.html.includes("One."), false);
  });

  test("ignores notes markers inside backtick and tilde fences", () => {
    const [slide] = buildSlides(
      "# Demo\n\n```md\n:::notes\nexample\n:::\n```\n\n~~~js\n:::notes\nstill code\n:::\n~~~\n\n:::notes\nReal note.\n:::",
    );

    assert.equal(slide.notes, "Real note.");
    assert.equal(slide.blocks[1].type, "code");
    assert.equal(slide.blocks[1].language, "md");
    assert.equal(slide.blocks[1].text, ":::notes\nexample\n:::");
    assert.equal(slide.blocks[2].type, "code");
    assert.equal(slide.blocks[2].language, "js");
    assert.equal(slide.blocks[2].text, ":::notes\nstill code\n:::");
    assert.equal(slide.content.includes("example"), true);
    assert.equal(slide.content.includes("still code"), true);
    assert.equal(slide.content.includes("Real note."), false);
    assert.match(slide.html, /<code class="language-md">:::notes\nexample\n:::<\/code>/);
    assert.match(slide.html, /<code class="language-js">:::notes\nstill code\n:::<\/code>/);
    assert.equal(slide.html.includes("Real note."), false);
  });

  test("an unclosed notes block swallows later separators and stays on the slide", () => {
    const slides = buildSlides("# Title\n\n:::notes\nNever closed\n\n---\n\n# Next");

    assert.equal(slides.length, 1);
    assert.equal(slides[0].notes, "");
    assert.match(slides[0].html, /<h1>Title<\/h1><p>:::notes Never closed<\/p><hr \/><h1>Next<\/h1>/);
  });
});

describe("layout directives", () => {
  test("reads layout, theme, align, and position from the top of a slide", () => {
    const [slide] = buildSlides(
      "\n\nLayout: Title\ntheme: Spruce\nalign: left\nposition: top\n\n# Hello",
      "warm",
    );

    assert.equal(slide.layout, "title");
    assert.equal(slide.theme, "spruce");
    assert.equal(slide.align, "left");
    assert.equal(slide.position, "top");
    assert.equal(slide.content, "# Hello");
    assert.equal(slide.html, "<h1>Hello</h1>");
  });

  test("title and quote layouts default to center and middle", () => {
    const title = buildSlides("layout:title\n\n# Hello")[0];
    const quote = buildSlides("layout: quote\n\n> Words\n\nAda Lovelace")[0];

    assert.equal(title.layout, "title");
    assert.equal(title.align, "center");
    assert.equal(title.position, "middle");
    assert.equal(quote.layout, "quote");
    assert.equal(quote.align, "center");
    assert.equal(quote.position, "middle");
    assert.equal(quote.title, "Slide 1");
    assert.equal(quote.html, "<blockquote>Words</blockquote><p>Ada Lovelace</p>");
    assert.equal(quote.blocks[0].text, "Words");
  });

  test("other layouts default to left and top, and explicit values override the centered defaults", () => {
    const plain = buildSlides("# Hello", "nocturne")[0];
    const placed = buildSlides("align: right\nposition: bottom\n\n# Hello")[0];
    const invalid = buildSlides("align: middle\nposition: center\n\n# Hello")[0];

    assert.equal(plain.theme, "nocturne");
    assert.equal(plain.align, "left");
    assert.equal(plain.position, "top");
    assert.equal(placed.align, "right");
    assert.equal(placed.position, "bottom");
    assert.equal(invalid.align, "left");
    assert.equal(invalid.position, "top");
  });

  test("unknown layout and theme fall back, and a per-slide theme overrides the deck theme", () => {
    const unknown = buildSlides("layout: grid extra\ntheme: neon\n\n# Hello", "cobalt")[0];
    const slides = buildSlides("theme: clay\n\n# A\n\n---\n\n# B", "cobalt");

    assert.equal(unknown.layout, "default");
    assert.equal(unknown.theme, "cobalt");
    assert.equal(slides[0].theme, "clay");
    assert.equal(slides[1].theme, "cobalt");
  });

  test("ignores directives once body content has started", () => {
    const [slide] = buildSlides("# Hello\n\nlayout: title\ntheme: spruce");

    assert.equal(slide.layout, "default");
    assert.equal(slide.theme, "warm");
    assert.match(slide.html, /<p>layout: title theme: spruce<\/p>/);
  });

  test("builds two columns from +++ and still divides a padded marker", () => {
    const [slide] = buildSlides("layout: two-column\n\n# Left\n\n +++ \n\n# Right");

    assert.equal(slide.layout, "two-column");
    assert.equal(slide.align, "left");
    assert.equal(
      slide.markup,
      '<div class="slide-columns"><div class="slide-column"><h1>Left</h1></div><div class="slide-column"><h1>Right</h1></div></div>',
    );
    assert.deepEqual(
      slide.blocks.map((block) => block.type),
      ["heading", "divider", "heading"],
    );
  });

  test("leaves two-column markup unsplit when +++ is missing", () => {
    const [slide] = buildSlides("layout: two-column\n\n# Left only");

    assert.equal(slide.layout, "two-column");
    assert.equal(slide.markup, "<h1>Left only</h1>");
    assert.equal(
      slide.blocks.some((block) => block.type === "divider"),
      false,
    );
  });

  test("does not treat +++ inside a code fence as a column break", () => {
    const [slide] = buildSlides("layout: two-column\n\n```\n+++\n```");

    assert.equal(slide.markup.includes("slide-columns"), false);
    assert.equal(slide.blocks[0].type, "code");
    assert.equal(slide.blocks[0].text, "+++");
  });

  test("places an image on the left and leaves an empty paragraph behind", () => {
    const [slide] = buildSlides('layout: image-left\n\n![Pixel](./pixel.png "A pixel")\n\n# Beside\n\nCaption');

    assert.equal(slide.layout, "image-left");
    assert.equal(slide.blocks[0].type, "image");
    assert.equal(slide.blocks[0].alt, "Pixel");
    assert.equal(slide.blocks[0].src, "./pixel.png");
    assert.match(slide.markup, /class="slide-media-layout"/);
    assert.match(slide.markup, /src="\.\/pixel\.png"/);
    assert.match(slide.markup, /alt="Pixel"/);
    assert.match(slide.markup, /title="A pixel"/);
    assert.match(slide.markup, /<p><\/p><h1>Beside<\/h1><p>Caption<\/p>/);
  });

  test("drops an unsafe image url and still keeps the image-left layout", () => {
    const [slide] = buildSlides("layout: image-left\n\n![X](javascript:alert(1))\n\n# Beside");

    assert.equal(slide.layout, "image-left");
    assert.equal(slide.blocks[0].src, null);
    assert.equal(slide.html.includes("javascript:"), false);
    assert.match(slide.html, /inline-image-fallback/);
  });

  test("wraps full-bleed slides and moves the image ahead of the copy", () => {
    const withImage = buildSlides("layout: full-bleed\n\n# On the photo\n\nShort line.\n\n![Ridge](./ridge.png)")[0];
    const wordsOnly = buildSlides("layout: full-bleed\n\n# Words only")[0];

    assert.match(withImage.markup, /^<div class="slide-full-bleed"><img src="\.\/ridge\.png"/);
    assert.match(withImage.markup, /<h1>On the photo<\/h1>/);
    assert.equal(wordsOnly.markup, '<div class="slide-full-bleed"><h1>Words only</h1></div>');
    assert.equal(wordsOnly.align, "left");
    assert.equal(wordsOnly.position, "top");
  });

  test("titles come from the first h1-h3, with raw inline markers preserved", () => {
    const marked = buildSlides("# Hello **world**")[0];
    const small = buildSlides("#### Small")[0];
    const hashOnly = buildSlides("#")[0];

    assert.equal(marked.title, "Hello **world**");
    assert.equal(marked.html, "<h1>Hello <strong>world</strong></h1>");
    assert.equal(marked.blocks[0].text, "Hello world");
    assert.equal(small.title, "Slide 1");
    assert.equal(small.html, "<h4>Small</h4>");
    assert.equal(hashOnly.title, "Slide 1");
    assert.equal(hashOnly.html, "<p>#</p>");
  });
});

describe("sample deck", () => {
  test("parses the shipped sample into six slides", () => {
    const slides = buildSlides(sampleMarkdown, "warm");

    assert.deepEqual(
      slides.map((slide) => ({
        title: slide.title,
        layout: slide.layout,
        theme: slide.theme,
        align: slide.align,
        position: slide.position,
        notes: slide.notes,
      })),
      [
        {
          title: "MD to PPT",
          layout: "title",
          theme: "warm",
          align: "center",
          position: "middle",
          notes: "Open with the promise: writing and presenting can happen in one flow.",
        },
        {
          title: "How it works",
          layout: "two-column",
          theme: "warm",
          align: "left",
          position: "top",
          notes: "Point out that layouts are opt-in. A plain slide still works.",
        },
        {
          title: "Slide 3",
          layout: "quote",
          theme: "warm",
          align: "center",
          position: "middle",
          notes: "",
        },
        {
          title: "Use Mermaid",
          layout: "default",
          theme: "warm",
          align: "left",
          position: "top",
          notes: "A taller flowchart fills present mode better than a short left-to-right chain.",
        },
        {
          title: "Add a title on the image",
          layout: "full-bleed",
          theme: "warm",
          align: "left",
          position: "top",
          notes: "Full-bleed still takes words. A title at the top is enough — do not crowd the picture.",
        },
        {
          title: "Dense slide example",
          layout: "default",
          theme: "warm",
          align: "left",
          position: "top",
          notes: "",
        },
      ],
    );
  });

  test("renders the sample layouts, notes-free bodies, and the unsplit dense table", () => {
    const slides = buildSlides(sampleMarkdown, "cobalt");

    assert.equal(
      slides.every((slide) => slide.theme === "cobalt"),
      true,
    );
    assert.match(slides[0].html, /<h1>MD to PPT<\/h1>/);
    assert.equal(slides[0].html.includes("Open with the promise"), false);
    assert.match(slides[1].markup, /class="slide-columns"/);
    assert.equal(
      slides[1].blocks[1].items[1].text,
      "Separate slides with ---",
    );
    assert.match(slides[2].html, /<blockquote>Good slides remove friction\.<br \/>They make the point easy to see\.<\/blockquote>/);
    assert.equal(slides[3].blocks[2].language, "mermaid");
    assert.match(slides[3].html, /<div class="mermaid">[\s\S]*Write markdown/);
    assert.match(slides[4].markup, /^<div class="slide-full-bleed"><img /);
    assert.equal(slides[5].densityScore <= 160, true);
    assert.deepEqual(
      slides[5].blocks.map((block) => block.type),
      ["heading", "table", "list"],
    );
    assert.deepEqual(slides[5].blocks[1].header, ["Area", "What changed", "Why it matters"]);
    assert.equal(slides[5].blocks[1].rows.length, 4);
    assert.equal(slides[5].blocks[2].items[0].ordered, true);
    assert.equal(slides[5].blocks[2].items[0].text, "Keep one idea per slide");
  });
});

describe("density splitting", () => {
  test("keeps one long section on one slide once it passes the density threshold", () => {
    const slides = buildSlides(`# Title\n\n${words(170, "word")}`);

    assert.equal(slides.length, 1);
    assert.equal(slides[0].densityScore > 160, true);
    assert.equal(slides[0].title, "Title");
  });

  test("keeps two short sections together", () => {
    const slides = buildSlides(`## Alpha\n\n${words(40, "a")}\n\n## Beta\n\n${words(40, "b")}`);

    assert.equal(slides.length, 1);
    assert.match(slides[0].content, /## Alpha/);
    assert.match(slides[0].content, /## Beta/);
    assert.equal(slides[0].densityScore <= 160, true);
  });

  test("splits crowded default slides on section headings and keeps notes on the first piece", () => {
    const slides = buildSlides(
      `theme: spruce\nalign: right\nposition: bottom\n\n# Deck\n\n## Alpha\n\n${words(90, "a")}\n\n## Beta\n\n${words(90, "b")}\n\n:::notes\nTalk track.\n:::`,
    );

    assert.deepEqual(
      slides.map((slide) => slide.title),
      ["Deck", "Alpha", "Beta"],
    );
    assert.equal(slides[0].content, "# Deck");
    assert.equal(slides[0].notes, "Talk track.");
    assert.equal(slides[1].notes, "");
    assert.equal(slides[2].notes, "");
    assert.match(slides[1].content, /^## Alpha/);
    assert.match(slides[2].content, /^## Beta/);
    assert.equal(
      slides.every((slide) => slide.theme === "spruce" && slide.align === "right" && slide.position === "bottom"),
      true,
    );
  });

  test("repeats the parent h2 when a crowded h3 splits off", () => {
    const slides = buildSlides(
      `# Deck\n\n## Parent\n\nIntro ${words(80, "w")}\n\n### Child\n\n${words(80, "c")}`,
    );

    assert.equal(slides.length, 3);
    assert.equal(slides[0].content, "# Deck");
    assert.match(slides[1].content, /^## Parent\n\nIntro /);
    assert.equal(slides[1].content.includes("### Child"), false);
    assert.match(slides[2].content, /^## Parent\n\n### Child/);
    assert.equal(slides[2].title, "Parent");
  });

  test("does not auto-split a non-default layout", () => {
    const markdown = `layout: title\n\n# Deck\n\n## Alpha\n\n${words(90, "a")}\n\n## Beta\n\n${words(90, "b")}`;
    const slides = buildSlides(markdown);

    assert.equal(slides.length, 1);
    assert.equal(slides[0].layout, "title");
    assert.match(slides[0].content, /## Alpha/);
    assert.match(slides[0].content, /## Beta/);
  });

  test("auto-splits an unknown layout because it falls back to default, and keeps the theme", () => {
    const slides = buildSlides(
      `layout: grid\ntheme: spruce\n\n## Alpha\n\n${words(90, "a")}\n\n## Beta\n\n${words(90, "b")}`,
    );

    assert.equal(slides.length, 2);
    assert.deepEqual(
      slides.map((slide) => slide.title),
      ["Alpha", "Beta"],
    );
    assert.equal(
      slides.every((slide) => slide.layout === "default" && slide.theme === "spruce"),
      true,
    );
    assert.equal(slides[0].content.includes("layout:"), false);
  });

  test("splits an oversized table into groups of four data rows and repeats the header", () => {
    const slides = buildSlides(fatTable(8));

    assert.equal(slides.length, 2);
    assert.deepEqual(
      slides.map((slide) => slide.blocks.find((block) => block.type === "table").rows.length),
      [4, 4],
    );
    assert.match(slides[0].content, /## Results/);
    assert.match(slides[1].content, /## Results/);
    assert.match(slides[0].content, /\| r0 \|/);
    assert.match(slides[0].content, /\| r3 \|/);
    assert.equal(slides[0].content.includes("| r4 |"), false);
    assert.match(slides[1].content, /\| r4 \|/);
    assert.match(slides[1].content, /\| r7 \|/);
    assert.deepEqual(slides[0].blocks.find((block) => block.type === "table").header, ["Col", "Detail"]);
  });

  test("leaves a tall table on one slide while its density stays at or under the threshold", () => {
    const lines = ["| A | B |", "| --- | --- |"];
    for (let index = 0; index < 12; index += 1) {
      lines.push(`| r${index} | value${index} |`);
    }
    const slides = buildSlides(`## Data\n\n${lines.join("\n")}`);

    assert.equal(slides.length, 1);
    assert.equal(slides[0].densityScore <= 160, true);
    assert.equal(slides[0].blocks.find((block) => block.type === "table").rows.length, 12);
  });
});
