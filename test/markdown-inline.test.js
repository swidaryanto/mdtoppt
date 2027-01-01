import "./setup.js";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildSlides,
  escapeAttribute,
  escapeHtml,
  getDensityAdvice,
  parseInlineMarkdown,
  stripInlineMarkdown,
} from "../markdown.js";

describe("escape helpers", () => {
  test("escapes HTML text without touching quotes", () => {
    assert.equal(escapeHtml(`a & b <c> "d"`), `a &amp; b &lt;c&gt; "d"`);
  });

  test("escapes quotes and apostrophes in attributes", () => {
    assert.equal(escapeAttribute(`a "b" 'c' &`), "a &quot;b&quot; &#39;c&#39; &amp;");
  });
});

describe("parseInlineMarkdown", () => {
  test("renders emphasis, code, and escaped raw HTML", () => {
    assert.equal(
      parseInlineMarkdown("**bold** and *italic* and `code`"),
      "<strong>bold</strong> and <em>italic</em> and <code>code</code>",
    );
    assert.equal(parseInlineMarkdown("<script>alert(1)</script>"), "&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  test("keeps a single escape for ampersands in labels, alt text, and query strings", () => {
    assert.equal(
      parseInlineMarkdown("[A & B](https://example.com/?q=a&b=c)"),
      '<a href="https://example.com/?q=a&amp;b=c" target="_blank" rel="noreferrer">A &amp; B</a>',
    );
    assert.equal(
      parseInlineMarkdown('![A & B](./pixel.png?x=1&y=2 "A & B")'),
      '<img src="./pixel.png?x=1&amp;y=2" alt="A &amp; B" title="A &amp; B" loading="lazy" />',
    );
  });

  test("drops unsafe link and image URLs", () => {
    assert.equal(parseInlineMarkdown("see [x](javascript:alert(1))"), "see x");
    assert.equal(
      parseInlineMarkdown("![X](javascript:alert(1))"),
      '<span class="inline-image-fallback">X</span>',
    );
  });

  test("allows http, mailto, tel, and relative URLs", () => {
    assert.match(parseInlineMarkdown("[docs](https://example.com/docs)"), /href="https:\/\/example.com\/docs"/);
    assert.match(parseInlineMarkdown("[mail](mailto:a@b.c)"), /href="mailto:a@b.c"/);
    assert.match(parseInlineMarkdown("[call](tel:+15551212)"), /href="tel:\+15551212"/);
    assert.match(parseInlineMarkdown("[up](../x.md)"), /href="\.\.\/x\.md"/);
  });
});

describe("stripInlineMarkdown", () => {
  test("keeps visible text from links, images, and emphasis", () => {
    assert.equal(stripInlineMarkdown("see [docs](https://example.com) and ![Pixel](./pixel.png)"), "see docs and Pixel");
    assert.equal(stripInlineMarkdown("`code` and **bold** and *em*"), "code and bold and em");
  });
});

describe("density advice", () => {
  test("returns copy for busy and crowded slides only", () => {
    assert.equal(
      getDensityAdvice("crowded"),
      "This slide is likely too dense. Consider splitting it or trimming the copy.",
    );
    assert.equal(
      getDensityAdvice("busy"),
      "This slide is getting full. Tighten the copy or switch to a stronger layout.",
    );
    assert.equal(getDensityAdvice("balanced"), "");
  });

  test("labels slide density from the content score", () => {
    assert.equal(buildSlides("A short line")[0].densityLabel, "balanced");
    assert.equal(buildSlides(Array.from({ length: 100 }, (_, index) => `w${index}`).join(" "))[0].densityLabel, "busy");
    assert.equal(buildSlides(Array.from({ length: 250 }, (_, index) => `w${index}`).join(" "))[0].densityLabel, "crowded");
  });
});

describe("slide HTML", () => {
  test("renders query-string links with a single escaped ampersand", () => {
    const [slide] = buildSlides("See [query](https://example.com/?a=1&b=2)");

    assert.equal(
      slide.html,
      '<p>See <a href="https://example.com/?a=1&amp;b=2" target="_blank" rel="noreferrer">query</a></p>',
    );
    assert.equal(slide.html.includes("&amp;amp;"), false);
  });
});
