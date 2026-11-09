import "./setup.js";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSlides } from "../markdown.js";
import { exportDeckAsPptx } from "../pptx-export.js";
import { notesNames, readPptx, slideNames, xmlDocument, xmlText } from "./pptx-file.js";

const pixelPath = fileURLToPath(new URL("./fixtures/pixel.png", import.meta.url));

async function renderPptx(t, slides) {
  const dir = mkdtempSync(join(tmpdir(), "mdtoppt-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fileName = join(dir, "deck.pptx");
  await exportDeckAsPptx(slides, fileName);
  const files = readPptx(readFileSync(fileName));
  return {
    fileName,
    files,
    slides: slideNames(files).map((name) => files.get(name)),
    notes: notesNames(files).map((name) => files.get(name)),
  };
}

describe("pptx export", () => {
  test("writes slide text, notes, theme colors, and layout geometry from real slides", async (t) => {
    const slides = buildSlides(`layout: title

# Hello **world**

A subtitle with [a link](https://example.com/docs).

:::notes
Say hello.
Mind the <tag>.
:::

---

theme: nocturne
layout: quote

> Stay curious.

Grace Hopper

---

layout: two-column

## Left

- Alpha
  - Nested child

+++

## Right

Plain right

---

## Code and table

\`\`\`js
const n = 1;
\`\`\`

| A | B |
| --- | --- |
| 1 | 2 |`);

    assert.equal(slides.length, 4);
    assert.equal(slides[0].html.includes('href="https://example.com/docs"'), true);
    assert.equal(slides[0].blocks[1].text, "A subtitle with a link.");

    const pptx = await renderPptx(t, slides);

    assert.equal(pptx.slides.length, 4);
    assert.equal(pptx.notes.length, 4);

    const titleXml = xmlDocument(pptx.slides[0]);
    assert.match(titleXml, /<a:srgbClr val="F8F2E8"\/>/);
    assert.match(titleXml, /<a:srgbClr val="221F1A"\/>/);
    assert.match(titleXml, /<a:srgbClr val="6F665A"\/>/);
    assert.match(titleXml, /algn="ctr"/);
    assert.match(xmlText(titleXml), /Hello world/);
    assert.match(xmlText(titleXml), /A subtitle with a link\./);
    assert.equal(xmlText(titleXml).includes("https://example.com"), false);
    assert.equal(xmlText(titleXml).includes("**"), false);

    const notes = xmlText(pptx.notes[0]);
    assert.match(notes, /Say hello\./);
    assert.match(notes, /Mind the <tag>\./);
    const core = xmlDocument(pptx.files.get("docProps/core.xml"));
    assert.match(core, /<dc:title>Hello \*\*world\*\*<\/dc:title>/);
    assert.match(core, /<dc:subject>Markdown presentation<\/dc:subject>/);
    assert.match(core, /<dc:creator>Septian Widaryanto<\/dc:creator>/);

    const quoteXml = xmlDocument(pptx.slides[1]);
    assert.match(quoteXml, /<a:srgbClr val="1A2033"\/>/);
    assert.match(quoteXml, /<a:srgbClr val="F4F6FF"\/>/);
    assert.match(quoteXml, /i="1"/);
    assert.match(xmlText(quoteXml), /Stay curious\./);
    assert.match(xmlText(quoteXml), /Grace Hopper/);
    assert.equal(xmlText(pptx.notes[1]).includes("Say hello"), false);

    const columnsXml = xmlDocument(pptx.slides[2]);
    assert.match(columnsXml, /x="685800"/);
    assert.match(columnsXml, /x="6263640"/);
    assert.doesNotMatch(columnsXml, /x="777240"/);
    const columnText = xmlText(columnsXml);
    assert.match(columnText, /Left/);
    assert.match(columnText, /Alpha/);
    assert.match(columnText, /Nested child/);
    assert.match(columnText, /Plain right/);

    const codeXml = xmlText(pptx.slides[3]);
    assert.match(codeXml, /Code and table/);
    assert.match(codeXml, /const n = 1;/);
    assert.match(codeXml, /\bA\b/);
    assert.match(codeXml, /\b1\b/);
    assert.match(codeXml, /\b2\b/);
  });

  test("exports a horizontal rule as the literal rule text", async (t) => {
    const slides = buildSlides("# One\n---\n# Two");
    assert.equal(slides[0].html, "<h1>One</h1><hr /><h1>Two</h1>");
    assert.equal(slides[0].blocks[1].text, "---");

    const pptx = await renderPptx(t, slides);
    const text = xmlText(pptx.slides[0]);
    assert.equal(text.includes("---"), true);
    assert.equal(text.includes("One"), true);
    assert.equal(text.includes("Two"), true);
  });

  test("puts an undivided two-column slide entirely in the left column", async (t) => {
    const slides = buildSlides("layout: two-column\n\n# Left only\n\nStill here");
    const pptx = await renderPptx(t, slides);
    const xml = xmlDocument(pptx.slides[0]);

    assert.match(xml, /x="685800"/);
    assert.doesNotMatch(xml, /x="6263640"/);
    assert.match(xmlText(xml), /Left only/);
    assert.match(xmlText(xml), /Still here/);
  });

  test("embeds a local image for image-left and full-bleed without fetching a url", async (t) => {
    const slides = buildSlides(`layout: image-left

![Pixel](${pixelPath})

# Beside

Caption here

:::notes
Image note.
:::

---

theme: spruce
layout: full-bleed

# On the image

Short line.

- Not shown

![Pixel](${pixelPath})

:::notes
Bleed note.
:::`);

    assert.equal(slides[0].blocks[0].src, pixelPath);
    assert.equal(slides[1].layout, "full-bleed");

    const pptx = await renderPptx(t, slides);
    const media = [...pptx.files.keys()].filter((name) => /^ppt\/media\/.+\.(png|jpe?g|gif)$/i.test(name));

    assert.equal(pptx.slides.length, 2);
    assert.equal(media.length >= 1, true);
    assert.match(xmlText(pptx.slides[0]), /Beside/);
    assert.match(xmlText(pptx.slides[0]), /Caption here/);
    assert.match(xmlText(pptx.notes[0]), /Image note\./);

    const bleedXml = xmlDocument(pptx.slides[1]);
    const bleedText = xmlText(bleedXml);
    assert.match(bleedXml, /<a:srgbClr val="EAF5EE"\/>/);
    assert.match(bleedXml, /<a:srgbClr val="FFFFFF"\/>/);
    assert.match(bleedXml, /<a:srgbClr val="E8E4DC"\/>/);
    assert.match(bleedText, /On the image/);
    assert.match(bleedText, /Short line\./);
    assert.equal(bleedText.includes("Not shown"), false);
    assert.match(xmlText(pptx.notes[1]), /Bleed note\./);
    assert.match(xmlDocument(pptx.files.get("ppt/slides/_rels/slide2.xml.rels")), /image/);
  });

  test("exports a slide when the image url is rejected", async (t) => {
    const slides = buildSlides("layout: image-left\n\n![X](javascript:alert(1))\n\n# Beside");
    const pptx = await renderPptx(t, slides);
    const media = [...pptx.files.keys()].filter((name) => name.startsWith("ppt/media/image"));

    assert.equal(media.length, 0);
    assert.match(xmlText(pptx.slides[0]), /Beside/);
    assert.equal(xmlDocument(pptx.slides[0]).includes("javascript:"), false);
  });

  test("writes an empty deck with the default document title", async (t) => {
    const pptx = await renderPptx(t, []);

    assert.equal(pptx.slides.length, 0);
    assert.match(xmlDocument(pptx.files.get("docProps/core.xml")), /<dc:title>MD to PPT deck<\/dc:title>/);
  });
});
