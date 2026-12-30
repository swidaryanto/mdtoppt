import "./setup.js";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { SESSION_VERSION, STORAGE_KEY } from "../config.js";
import {
  buildSessionPayload,
  readSessionFromStorage,
  readUrlState,
  slugify,
  writeSessionToStorage,
} from "../session.js";

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

const originalStorage = Object.getOwnPropertyDescriptor(window, "localStorage");

beforeEach(() => {
  window.location.href = "https://mdtoppt.test/app";
  window.localStorage = memoryStorage();
});

afterEach(() => {
  if (originalStorage) {
    Object.defineProperty(window, "localStorage", originalStorage);
  } else {
    delete window.localStorage;
  }
});

describe("slugify", () => {
  test("lowercases a deck title and joins words with hyphens", () => {
    assert.equal(slugify("Quarterly Review: Q4 2026!"), "quarterly-review-q4-2026");
  });

  test("trims leading and trailing separators", () => {
    assert.equal(slugify("  -- Hello, world --  "), "hello-world");
  });

  test("falls back to deck for empty or symbol-only titles", () => {
    assert.equal(slugify(""), "deck");
    assert.equal(slugify(null), "deck");
    assert.equal(slugify("!!!"), "deck");
  });

  test("caps the slug at 48 characters", () => {
    assert.equal(slugify("a".repeat(60)).length, 48);
  });
});

describe("readUrlState", () => {
  test("reads a known theme and converts the 1-based slide number to an index", () => {
    window.location.href = "https://mdtoppt.test/app?theme=nocturne&slide=3";
    assert.deepEqual(readUrlState(), { theme: "nocturne", slideIndex: 2, forceSample: false });
  });

  test("ignores an unknown theme and a slide number below 1", () => {
    window.location.href = "https://mdtoppt.test/app?theme=neon&slide=0";
    assert.deepEqual(readUrlState(), { theme: null, slideIndex: null, forceSample: false });
  });

  test("ignores a slide value that is not a number", () => {
    window.location.href = "https://mdtoppt.test/app?slide=abc";
    assert.equal(readUrlState().slideIndex, null);
  });

  test("forces the sample deck only when sample=1", () => {
    window.location.href = "https://mdtoppt.test/app?sample=1";
    assert.equal(readUrlState().forceSample, true);
    window.location.href = "https://mdtoppt.test/app?sample=0";
    assert.equal(readUrlState().forceSample, false);
  });
});

describe("session storage", () => {
  test("builds a versioned payload with the deck state", () => {
    const payload = buildSessionPayload({ markdown: "# Hi", globalTheme: "spruce", currentIndex: 1 });
    assert.equal(payload.version, SESSION_VERSION);
    assert.equal(payload.markdown, "# Hi");
    assert.equal(payload.globalTheme, "spruce");
    assert.equal(payload.currentIndex, 1);
    assert.ok(!Number.isNaN(Date.parse(payload.updatedAt)));
  });

  test("round-trips a session through localStorage", () => {
    const payload = buildSessionPayload({ markdown: "# Hi", globalTheme: "warm", currentIndex: 0 });
    writeSessionToStorage(payload);
    assert.deepEqual(readSessionFromStorage(), payload);
    assert.ok(window.localStorage.getItem(STORAGE_KEY));
  });

  test("returns null when nothing is stored or the stored value is corrupt", () => {
    assert.equal(readSessionFromStorage(), null);
    window.localStorage.setItem(STORAGE_KEY, "{not json");
    assert.equal(readSessionFromStorage(), null);
  });

  test("ignores storage errors when writing", () => {
    window.localStorage = {
      setItem() {
        throw new Error("quota");
      },
    };
    assert.doesNotThrow(() => writeSessionToStorage({ markdown: "x" }));
  });
});
