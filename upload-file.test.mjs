import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  MAX_MARKDOWN_BYTES,
  createUploadController,
  editorHasContent,
  isMarkdownFilename,
  loadedMessage,
  shouldAcceptFileDrag,
  validateMarkdownFile,
} from "./upload-file.mjs";

function file(name, size = 12) {
  return { name, size };
}

test("accepts markdown extensions regardless of case", () => {
  for (const name of ["notes.md", "NOTES.MD", "deck.markdown", "Deck.MarkDown", "path/to/deck.md", ".md"]) {
    assert.equal(isMarkdownFilename(name), true, name);
    assert.equal(validateMarkdownFile(file(name)).ok, true, name);
  }
});

test("rejects other extensions", () => {
  for (const name of ["notes.txt", "notes.md.txt", "notes.markdown.bak", "markdown", ""]) {
    const result = validateMarkdownFile(file(name));
    assert.equal(result.ok, false, name);
    assert.equal(result.code, "extension");
    assert.match(result.message, /not a \.md or \.markdown file/);
  }
});

test("enforces a 2 MB ceiling and allows a file exactly at the limit", () => {
  assert.equal(validateMarkdownFile(file("ok.md", MAX_MARKDOWN_BYTES)).ok, true);
  const over = validateMarkdownFile(file("big.md", MAX_MARKDOWN_BYTES + 1));
  assert.equal(over.ok, false);
  assert.equal(over.code, "size");
  assert.match(over.message, /2 MB/);
  assert.match(over.message, /big\.md/);
});

test("editor content check ignores whitespace", () => {
  assert.equal(editorHasContent(""), false);
  assert.equal(editorHasContent(" \n\t"), false);
  assert.equal(editorHasContent("# Slide"), true);
  assert.equal(editorHasContent(null), false);
});

test("file drag acceptance ignores in-page drags", () => {
  assert.equal(shouldAcceptFileDrag({ types: ["Files"], internalDrag: false }), true);
  assert.equal(shouldAcceptFileDrag({ types: ["Files"], internalDrag: true }), false);
  assert.equal(shouldAcceptFileDrag({ types: ["text/plain"], internalDrag: false }), false);
  assert.equal(shouldAcceptFileDrag({ types: null, internalDrag: false }), false);
});

test("empty editor loads immediately and announces the filename", async () => {
  const applied = [];
  const announcements = [];
  const controller = createUploadController({
    getEditorValue: () => "",
    applyMarkdown: (text) => applied.push(text),
    readFile: async () => "# Hello",
    announce: (message) => announcements.push(message),
  });

  const state = await controller.receiveFile(file("notes.md"));
  assert.equal(state.mode, "success");
  assert.deepEqual(applied, ["# Hello"]);
  assert.deepEqual(announcements, [loadedMessage("notes.md")]);
  assert.equal(loadedMessage("notes.md"), "Loaded notes.md");
});

test("nonempty editor asks before replacing and cancel keeps the draft", async () => {
  let current = "# Keep me";
  const applied = [];
  const controller = createUploadController({
    getEditorValue: () => current,
    applyMarkdown: (text) => {
      current = text;
      applied.push(text);
    },
    readFile: async () => "# Replacement",
  });

  const pending = await controller.receiveFile(file("next.md"));
  assert.equal(pending.mode, "confirm");
  assert.equal(pending.pendingName, "next.md");
  assert.deepEqual(applied, []);

  const cancelled = controller.cancelReplace();
  assert.equal(cancelled.mode, "idle");
  assert.equal(current, "# Keep me");

  await controller.receiveFile(file("next.md"));
  const replaced = await controller.commit();
  assert.equal(replaced.mode, "success");
  assert.equal(current, "# Replacement");
});

test("invalid files and unreadable files do not change editor content", async () => {
  let current = "# Stay";
  const controller = createUploadController({
    getEditorValue: () => current,
    applyMarkdown: (text) => {
      current = text;
    },
    readFile: async () => {
      throw new Error("denied");
    },
  });

  const extension = await controller.receiveFile(file("notes.txt"));
  assert.equal(extension.mode, "error");
  assert.equal(extension.error.code, "extension");

  const size = await controller.receiveFile(file("huge.md", MAX_MARKDOWN_BYTES + 5));
  assert.equal(size.error.code, "size");
  assert.equal(current, "# Stay");

  const controllerOnEmpty = createUploadController({
    getEditorValue: () => "",
    applyMarkdown: (text) => {
      current = text;
    },
    readFile: async () => {
      throw new Error("denied");
    },
  });
  const unreadable = await controllerOnEmpty.receiveFile(file("ok.md"));
  assert.equal(unreadable.mode, "error");
  assert.equal(unreadable.error.code, "read");
  assert.match(unreadable.error.message, /Try again/);
  assert.equal(current, "# Stay");
});

test("closing during a read drops the result", async () => {
  let resolveRead;
  const applied = [];
  const announcements = [];
  const controller = createUploadController({
    getEditorValue: () => "",
    applyMarkdown: (text) => applied.push(text),
    readFile: () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      }),
    announce: (message) => announcements.push(message),
  });

  const pending = controller.receiveFile(file("slow.md"));
  assert.equal(controller.getState().mode, "loading");
  assert.equal(controller.getState().loadingName, "slow.md");
  controller.abort();
  resolveRead("# Too late");
  const state = await pending;
  assert.equal(state.mode, "idle");
  assert.deepEqual(applied, []);
  assert.deepEqual(announcements, []);
});

test("a second file is ignored while a read is in flight", async () => {
  let resolveRead;
  const controller = createUploadController({
    getEditorValue: () => "",
    applyMarkdown: () => {},
    readFile: () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      }),
  });

  const first = controller.receiveFile(file("first.md"));
  const second = await controller.receiveFile(file("second.md"));
  assert.equal(second.loadingName, "first.md");
  resolveRead("# First");
  assert.equal((await first).mode, "success");
});

test("the same filename can be loaded again after the editor is cleared", async () => {
  let text = "# One";
  let current = "";
  const applied = [];
  const controller = createUploadController({
    getEditorValue: () => current,
    applyMarkdown: (value) => {
      current = value;
      applied.push(value);
    },
    readFile: async () => text,
  });

  await controller.receiveFile(file("notes.md"));
  current = "";
  text = "# Two";
  await controller.receiveFile(file("notes.md"));
  assert.deepEqual(applied, ["# One", "# Two"]);
});

test("dialog markup keeps the upload contract", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const dialogAt = html.indexOf('id="upload-dialog"');
  const toolbarAt = html.indexOf('id="open-upload"');
  const menuAt = html.indexOf('id="open-upload-menu"');

  assert.ok(toolbarAt > -1 && menuAt > toolbarAt);
  assert.ok(dialogAt > -1);
  assert.match(html.slice(dialogAt, dialogAt + 400), /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /aria-labelledby="upload-dialog-title"/);
  assert.match(html, /Upload Markdown/);
  assert.match(html, /Drop your \.md file here/);
  assert.match(html, /or click to browse/);
  assert.match(html, /Tap to choose a \.md file/);
  assert.match(html, /Release to upload/);
  assert.match(html, /Replace current content\?/);
  assert.match(html, /accept="\.md,\.markdown,text\/markdown"/);
  assert.match(html, /id="upload-error"[^>]*role="alert"/);

  const uploadCss = css.slice(css.indexOf("/* ── Upload dialog"));
  assert.ok(uploadCss.length > 0);
  assert.match(uploadCss, /max-width:\s*480px/);
  assert.match(uploadCss, /border-radius:\s*12px/);
  assert.match(uploadCss, /padding:\s*24px/);
  assert.match(uploadCss, /min-height:\s*200px/);
  assert.match(uploadCss, /border:\s*2px dashed var\(--muted\)/);
  assert.match(uploadCss, /max-width:\s*639px/);
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(uploadCss), false);
});

test("upload surfaces keep text and border contrast in the light and dark shells", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const light = readBlock(css, ":root {", "\n}");
  const dark = readBlock(css, '[data-app-theme="dark"] {', "\n}");

  assertContrast("light title", light.ink, light.panel, 4.5);
  assertContrast("light hint", light["ink-secondary"], light["surface-sunken"], 4.5);
  assertContrast("light dashed border", light.muted, light["surface-sunken"], 3);
  assertContrast("light drag border", light.accent, light["surface-sunken"], 3);
  assertContrast("light replace", light.bg, light.ink, 4.5);

  assertContrast("dark title", dark.ink, dark.panel, 4.5);
  assertContrast("dark hint", dark["ink-secondary"], dark["surface-sunken"], 4.5);
  assertContrast("dark dashed border", dark.muted, dark["surface-sunken"], 3);
  assertContrast("dark drag border", dark.accent, dark["surface-sunken"], 3);
  assertContrast("dark replace", dark.bg, dark.ink, 4.5);
  assertContrast(
    "dark error text",
    dark.ink,
    blend(dark.panel, "rgb(224 122 82 / 16%)"),
    4.5,
  );
});

function readBlock(css, start, end) {
  const from = css.indexOf(start);
  assert.ok(from > -1, start);
  const body = css.slice(from, css.indexOf(end, from));
  const vars = {};
  for (const match of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function assertContrast(label, foreground, background, minimum) {
  const ratio = contrast(foreground, background);
  assert.ok(
    ratio >= minimum,
    `${label} contrast ${ratio.toFixed(2)} is below ${minimum} (${foreground} on ${background})`,
  );
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function luminance(color) {
  const [r, g, b] = channels(color).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function channels(color) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    return [0, 2, 4].map((index) => parseInt(hex[1].slice(index, index + 2), 16));
  }
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(color);
  assert.ok(rgb, color);
  return [rgb[1], rgb[2], rgb[3]].map(Number);
}

function blend(base, overlay) {
  const match = /^rgb\((\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)%\)$/.exec(overlay);
  assert.ok(match, overlay);
  const alpha = Number(match[4]) / 100;
  const top = [match[1], match[2], match[3]].map(Number);
  const bottom = channels(base);
  const mixed = top.map((channel, index) => Math.round(channel * alpha + bottom[index] * (1 - alpha)));
  return `rgb(${mixed[0]}, ${mixed[1]}, ${mixed[2]})`;
}
