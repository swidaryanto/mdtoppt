/** Pure Markdown upload rules. No DOM, so the browser app and node tests share one contract. */

export const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024;

const MARKDOWN_EXTENSION = /\.(md|markdown)$/i;

export function isMarkdownFilename(name) {
  const base = String(name ?? "")
    .trim()
    .split(/[/\\]/)
    .pop();
  return MARKDOWN_EXTENSION.test(base || "");
}

function fileLabel(name) {
  const trimmed = String(name ?? "").trim();
  return trimmed ? `"${trimmed}"` : "That file";
}

export function markdownLimitLabel(bytes = MAX_MARKDOWN_BYTES) {
  const mb = bytes / (1024 * 1024);
  if (Number.isInteger(mb)) return `${mb} MB`;
  return `${mb.toFixed(1)} MB`;
}

export function validateMarkdownFile(file, maxBytes = MAX_MARKDOWN_BYTES) {
  const name = file?.name;
  if (!isMarkdownFilename(name)) {
    return {
      ok: false,
      code: "extension",
      message: `${fileLabel(name)} is not a .md or .markdown file.`,
    };
  }

  const size = Number(file?.size);
  if (Number.isFinite(size) && size > maxBytes) {
    return {
      ok: false,
      code: "size",
      message: `${fileLabel(name)} is over the ${markdownLimitLabel(maxBytes)} limit.`,
    };
  }

  return { ok: true };
}

export function readErrorMessage(name) {
  return `${fileLabel(name)} couldn't be read. Try again.`;
}

export function loadedMessage(name) {
  const trimmed = String(name ?? "").trim();
  return `Loaded ${trimmed || "file"}`;
}

export function editorHasContent(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function dataTransferHasFiles(types) {
  if (!types || typeof types[Symbol.iterator] !== "function") return false;
  for (const type of types) {
    if (type === "Files" || type === "files") return true;
  }
  return false;
}

/** External OS file drags only. A drag that started in the page is text or UI, not an upload. */
export function shouldAcceptFileDrag({ types, internalDrag }) {
  return !internalDrag && dataTransferHasFiles(types);
}

export function createUploadController({
  getEditorValue,
  applyMarkdown,
  readFile,
  announce,
  onState,
  yieldToPaint,
  maxBytes = MAX_MARKDOWN_BYTES,
} = {}) {
  if (typeof getEditorValue !== "function") {
    throw new TypeError("getEditorValue is required");
  }
  if (typeof applyMarkdown !== "function") {
    throw new TypeError("applyMarkdown is required");
  }
  if (typeof readFile !== "function") {
    throw new TypeError("readFile is required");
  }

  let pending = null;
  let mode = "idle";
  let error = null;
  let loadingName = "";
  let generation = 0;

  function snapshot() {
    return {
      mode,
      error,
      loadingName,
      pendingName: pending?.name ?? null,
    };
  }

  function settleIdle() {
    generation += 1;
    pending = null;
    loadingName = "";
    mode = "idle";
    error = null;
    return snapshot();
  }

  async function commit() {
    const file = pending;
    if (!file || mode === "loading") return snapshot();

    const token = ++generation;
    mode = "loading";
    loadingName = String(file.name ?? "").trim() || "file";
    error = null;
    onState?.(snapshot());

    try {
      if (typeof yieldToPaint === "function") await yieldToPaint();
      if (token !== generation) return snapshot();

      const text = await readFile(file);
      if (token !== generation) return snapshot();
      if (typeof text !== "string") throw new Error("unreadable");

      applyMarkdown(text);
      if (token !== generation) return snapshot();

      pending = null;
      loadingName = "";
      mode = "success";
      error = null;
      announce?.(loadedMessage(file.name));
      return snapshot();
    } catch {
      if (token !== generation) return snapshot();
      pending = null;
      loadingName = "";
      mode = "error";
      error = { code: "read", message: readErrorMessage(file.name) };
      return snapshot();
    }
  }

  async function receiveFile(file) {
    if (mode === "loading") return snapshot();

    const validation = validateMarkdownFile(file, maxBytes);
    if (!validation.ok) {
      pending = null;
      loadingName = "";
      mode = "error";
      error = { code: validation.code, message: validation.message };
      return snapshot();
    }

    pending = file;
    error = null;
    if (editorHasContent(getEditorValue())) {
      mode = "confirm";
      return snapshot();
    }
    return commit();
  }

  return {
    getState: snapshot,
    abort: settleIdle,
    cancelReplace: settleIdle,
    receiveFile,
    commit,
  };
}
