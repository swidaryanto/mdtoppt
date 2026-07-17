import { sampleMarkdown, THEME_OPTIONS } from "./config.js?v=fit-22";
import {
  buildSlides,
  escapeAttribute,
  parseInlineMarkdown,
} from "./markdown.js?v=fit-22";
import { exportDeckAsPptx } from "./pptx-export.js?v=fit-22";
import {
  buildSessionPayload,
  createDownload,
  readSessionFromStorage,
  readUrlState,
  slugify,
  updateUrlState,
  writeSessionToStorage,
} from "./session.js?v=fit-22";

/* ── Element References ───────────────────────────────────────── */

const elements = {
  markdownInput: document.querySelector("#markdown-input"),
  fileInput: document.querySelector("#markdown-file"),
  sessionFileInput: document.querySelector("#session-file"),
  loadSampleButton: document.querySelector("#load-sample"),
  exportMarkdownButton: document.querySelector("#export-markdown"),
  exportSessionButton: document.querySelector("#export-session"),
  exportPptxButton: document.querySelector("#export-pptx"),
  themeLabel: document.querySelector("#theme-label"),
  themeMenu: document.querySelector("#theme-menu"),
  prevButton: document.querySelector("#prev-slide"),
  nextButton: document.querySelector("#next-slide"),
  presentButton: document.querySelector("#present-mode"),
  printButton: document.querySelector("#print-deck"),
  slideStage: document.querySelector("#slide-stage"),
  slideStrip: document.querySelector("#slide-strip"),
  slidePosition: document.querySelector("#slide-position"),
  speakerNotes: document.querySelector("#speaker-notes"),
  notesToggle: document.querySelector("#notes-toggle"),
  helpToggle: document.querySelector("#toggle-help"),
  helpPanel: document.querySelector("#help-panel"),
  slideCardTemplate: document.querySelector("#slide-card-template"),
  dropZone: document.querySelector("#drop-zone"),
};

/* ── State ────────────────────────────────────────────────────── */

const state = {
  slides: [],
  currentIndex: 0,
  globalTheme: "warm",
  markdown: "",
  notesOpen: false,
  helpOpen: false,
};

/* ── Theme Select ─────────────────────────────────────────────── */

function populateThemeSelect() {
  const themeButtons = Object.entries(THEME_OPTIONS)
    .sort(([, a], [, b]) => a.label.localeCompare(b.label))
    .map(
      ([value, theme]) =>
        `<button class="dropdown-item theme-item" type="button" data-theme="${escapeAttribute(value)}">
          <span class="theme-item-label">${theme.label}</span>
          <svg class="theme-check" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M13.3 4.2 6.4 11 2.7 7.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>`,
    )
    .join("");

  elements.themeMenu.innerHTML = `<div class="dropdown-section-title">Theme</div>${themeButtons}`;
  syncThemeSelect();

  elements.themeMenu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-theme]");
    if (!item) return;
    state.globalTheme = item.dataset.theme;
    syncThemeSelect();
    elements.themeMenu.closest("[data-dropdown]").removeAttribute("data-open");
    render();
  });
}

function getValidTheme(theme) {
  return Object.hasOwn(THEME_OPTIONS, theme) ? theme : "warm";
}

function syncThemeSelect() {
  state.globalTheme = getValidTheme(state.globalTheme);
  elements.themeLabel.textContent = THEME_OPTIONS[state.globalTheme].label;

  elements.themeMenu.querySelectorAll("[data-theme]").forEach((item) => {
    const isSelected = item.dataset.theme === state.globalTheme;
    if (isSelected) {
      item.setAttribute("aria-current", "true");
    } else {
      item.removeAttribute("aria-current");
    }
  });
}

/* ── Session ──────────────────────────────────────────────────── */

function applySession(session = {}) {
  state.globalTheme = getValidTheme(session.globalTheme);
  state.currentIndex = Number.isInteger(session.currentIndex)
    ? Math.max(0, session.currentIndex)
    : 0;
  state.markdown =
    typeof session.markdown === "string" ? session.markdown : sampleMarkdown;
  elements.markdownInput.value = state.markdown;
  syncThemeSelect();
}

function getDeckFilename(extension) {
  const firstTitle = state.slides[0]?.title || "md-to-ppt-deck";
  return `${slugify(firstTitle)}.${extension}`;
}

function getSessionPayload() {
  return buildSessionPayload({
    markdown: elements.markdownInput.value,
    globalTheme: state.globalTheme,
    currentIndex: state.currentIndex,
  });
}

/* ── Toast Helper ─────────────────────────────────────────────── */

function showToast(button, message, duration = 1400) {
  const original = button.dataset.originalText || button.textContent;
  button.dataset.originalText = original;

  // Find the text node (skip icon SVGs)
  const textNodes = Array.from(button.childNodes).filter(
    (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim(),
  );
  const target = textNodes.length > 0 ? textNodes[0] : button;

  const prev = target.textContent;
  target.textContent = message;

  // Announce to screen readers
  const liveRegion = document.getElementById("toast-live");
  if (liveRegion) liveRegion.textContent = message;

  window.setTimeout(() => {
    target.textContent = prev;
    delete button.dataset.originalText;
  }, duration);
}

/* ── Onboarding ───────────────────────────────────────────────── */

function getOnboardingMarkup() {
  return `
    <div class="empty-state onboarding-state">
      <div>
        <strong>Start with a simple markdown deck.</strong>
        <p>Write a heading, add bullets, split slides with <code>---</code>, and layer in layouts only when you need them.</p>
        <div class="onboarding-grid">
          <div class="onboarding-card">
            <p class="onboarding-label">Heading</p>
            <pre><code># Opening slide</code></pre>
          </div>
          <div class="onboarding-card">
            <p class="onboarding-label">Bullets</p>
            <pre><code>- Point one
- Point two</code></pre>
          </div>
          <div class="onboarding-card">
            <p class="onboarding-label">Split</p>
            <pre><code>---</code></pre>
          </div>
          <div class="onboarding-card">
            <p class="onboarding-label">Quote</p>
            <pre><code>layout: quote

> Clear slides.</code></pre>
          </div>
          <div class="onboarding-card">
            <p class="onboarding-label">Code</p>
            <pre><code>\`\`\`js
console.log("Hi");
\`\`\`</code></pre>
          </div>
          <div class="onboarding-card">
            <p class="onboarding-label">Notes</p>
            <pre><code>:::notes
Talk track.
:::</code></pre>
          </div>
        </div>
      </div>
    </div>
  `;
}

/* ── Speaker Notes ────────────────────────────────────────────── */

function updateSpeakerNotes(slide) {
  if (!slide || !slide.notes) {
    elements.speakerNotes.innerHTML = `
      <p class="support-empty">No notes for this slide yet.</p>
    `;
    return;
  }

  const notesHtml = slide.notes
    .split("\n")
    .filter(Boolean)
    .map((line) => `<p>${parseInlineMarkdown(line)}</p>`)
    .join("");

  elements.speakerNotes.innerHTML = `<div class="speaker-notes-copy">${notesHtml}</div>`;
}

/* ── Render ───────────────────────────────────────────────────── */

function renderEmptyStage() {
  elements.slideStage.innerHTML = getOnboardingMarkup();
  elements.slidePosition.textContent = "0 / 0";
  elements.slideStage.dataset.theme = state.globalTheme;
  updateSpeakerNotes(null);
  elements.prevButton.disabled = true;
  elements.nextButton.disabled = true;
}

function renderStage() {
  if (!state.slides.length) {
    renderEmptyStage();
    return;
  }

  const slide = state.slides[state.currentIndex];
  elements.slideStage.dataset.theme = slide.theme;
  elements.slideStage.innerHTML = `<div class="slide slide-layout-${slide.layout}" data-density="${slide.densityLabel}">${slide.markup}</div>`;
  renderMermaidDiagrams(elements.slideStage);

  elements.slidePosition.textContent = `${state.currentIndex + 1} / ${state.slides.length}`;
  
  // Dynamic aria-label for screen readers
  elements.slideStage.setAttribute("aria-label",
    `Slide ${state.currentIndex + 1} of ${state.slides.length}`);

  updateSpeakerNotes(slide);
  elements.prevButton.disabled = state.currentIndex === 0;
  elements.nextButton.disabled = state.currentIndex === state.slides.length - 1;
}

async function renderMermaidDiagrams(container) {
  const diagrams = container.querySelectorAll(".mermaid");
  if (!diagrams.length) {
    return;
  }

  // Show loading state
  diagrams.forEach(d => d.setAttribute("data-loading", ""));

  try {
    const mermaid = await import("https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs");
    mermaid.default.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      themeVariables: {
        fontFamily: "Figtree, sans-serif",
        primaryColor: "#fffdf8",
        primaryTextColor: "#221f1a",
        primaryBorderColor: "#d7643b",
        lineColor: "#8a8279",
        secondaryColor: "#f3efe7",
        tertiaryColor: "#ffffff",
      },
    });
    await mermaid.default.run({ nodes: diagrams });
  } catch {
    diagrams.forEach((diagram) => {
      diagram.removeAttribute("data-loading");
      diagram.classList.add("mermaid-fallback");
    });
  }

  // Remove loading state after render
  diagrams.forEach(d => d.removeAttribute("data-loading"));
}

function syncActiveThumbIntoView() {
  const activeThumb = elements.slideStrip.querySelector(".slide-thumb.active");
  const stripWrap = elements.slideStrip.closest(".slide-strip-wrap");

  if (!activeThumb || !stripWrap) {
    return;
  }

  const thumbRect = activeThumb.getBoundingClientRect();
  const wrapRect = stripWrap.getBoundingClientRect();
  const scrollBuffer = 24;

  if (thumbRect.right > wrapRect.right - scrollBuffer) {
    stripWrap.scrollLeft += thumbRect.right - wrapRect.right + scrollBuffer;
    return;
  }

  if (thumbRect.left < wrapRect.left + scrollBuffer) {
    stripWrap.scrollLeft -= wrapRect.left - thumbRect.left + scrollBuffer;
  }
}

function renderStrip() {
  elements.slideStrip.innerHTML = "";

  state.slides.forEach((slide, index) => {
    const slideCard =
      elements.slideCardTemplate.content.firstElementChild.cloneNode(true);
    slideCard.querySelector(".slide-thumb-index").textContent =
      `Slide ${index + 1}`;
    slideCard.querySelector(".slide-thumb-title").textContent = slide.title;
    slideCard.classList.toggle("active", index === state.currentIndex);
    slideCard.dataset.theme = slide.theme;
    slideCard.dataset.layout = slide.layout;
    slideCard.dataset.density = slide.densityLabel;
    slideCard.addEventListener("click", () => {
      state.currentIndex = index;
      render();
    });
    elements.slideStrip.appendChild(slideCard);
  });
}

function syncDerivedState() {
  state.markdown = elements.markdownInput.value;
  state.slides = buildSlides(state.markdown, state.globalTheme);
  if (state.currentIndex > state.slides.length - 1) {
    state.currentIndex = Math.max(0, state.slides.length - 1);
  }
}

function render() {
  syncDerivedState();
  renderStage();
  renderStrip();
  window.requestAnimationFrame(syncActiveThumbIntoView);
  writeSessionToStorage(getSessionPayload());
  updateUrlState(state);
}

/* ── File Loading ─────────────────────────────────────────────── */

async function loadMarkdownFile(file) {
  if (!file) {
    return;
  }
  elements.markdownInput.value = await file.text();
  state.currentIndex = 0;
  render();
}

async function loadSessionFile(file) {
  if (!file) {
    return;
  }
  const session = JSON.parse(await file.text());
  applySession(session);
  render();
}

/* ── Restore Session ──────────────────────────────────────────── */

function restoreInitialSession() {
  const storedSession = readSessionFromStorage();
  const urlState = readUrlState();

  applySession(
    storedSession || {
      markdown: sampleMarkdown,
      globalTheme: "warm",
      currentIndex: 0,
    },
  );

  if (urlState.theme) {
    state.globalTheme = getValidTheme(urlState.theme);
    syncThemeSelect();
  }

  if (Number.isInteger(urlState.slideIndex)) {
    state.currentIndex = Math.max(0, urlState.slideIndex);
  }
}

/* ── Dropdown Behavior ────────────────────────────────────────── */

function initDropdowns() {
  const dropdowns = document.querySelectorAll("[data-dropdown]");

  dropdowns.forEach((dropdown) => {
    const trigger = dropdown.querySelector("[data-dropdown-trigger]");
    const menu = dropdown.querySelector("[data-dropdown-menu]");

    // Set initial ARIA
    trigger.setAttribute("aria-expanded", "false");
    if (menu) {
      trigger.setAttribute("aria-haspopup", "true");
      menu.setAttribute("role", "menu");
      menu.querySelectorAll(".dropdown-item").forEach(item => {
        item.setAttribute("role", "menuitem");
      });
    }

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = dropdown.hasAttribute("data-open");

      // Close all other dropdowns
      dropdowns.forEach((d) => {
        d.removeAttribute("data-open");
        const t = d.querySelector("[data-dropdown-trigger]");
        if (t) t.setAttribute("aria-expanded", "false");
      });

      if (!isOpen) {
        dropdown.setAttribute("data-open", "");
        trigger.setAttribute("aria-expanded", "true");
      }
    });
  });

  // Close dropdowns on outside click
  document.addEventListener("click", () => {
    dropdowns.forEach((d) => {
      d.removeAttribute("data-open");
      const t = d.querySelector("[data-dropdown-trigger]");
      if (t) t.setAttribute("aria-expanded", "false");
    });
  });

  // Close dropdowns on Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      dropdowns.forEach((d) => {
        d.removeAttribute("data-open");
        const t = d.querySelector("[data-dropdown-trigger]");
        if (t) t.setAttribute("aria-expanded", "false");
      });
    }
  });

  // Prevent dropdown menu clicks from closing
  document.querySelectorAll(".dropdown-menu").forEach((menu) => {
    menu.addEventListener("click", (e) => {
      e.stopPropagation();
      // Close after a dropdown item is clicked (except labels for file inputs)
      if (
        e.target.closest(".dropdown-item") &&
        !e.target.closest("label[for]")
      ) {
        dropdowns.forEach((d) => d.removeAttribute("data-open"));
      }
    });
  });
}

/* ── Editor Events ────────────────────────────────────────────── */

function bindEditorEvents() {
  elements.markdownInput.addEventListener("input", render);

  elements.fileInput.addEventListener("change", async (event) => {
    const [file] = event.target.files;
    await loadMarkdownFile(file);
    elements.fileInput.value = "";
  });

  elements.sessionFileInput.addEventListener("change", async (event) => {
    const [file] = event.target.files;
    if (!file) {
      return;
    }
    try {
      await loadSessionFile(file);
      showToast(elements.exportSessionButton, "Session loaded");
    } catch {
      showToast(elements.exportSessionButton, "Load failed");
    }
    elements.sessionFileInput.value = "";
  });

  elements.loadSampleButton.addEventListener("click", () => {
    applySession({
      markdown: sampleMarkdown,
      globalTheme: "warm",
      currentIndex: 0,
    });
    render();
  });
}

/* ── Export Events ────────────────────────────────────────────── */

function bindExportEvents() {
  elements.exportMarkdownButton.addEventListener("click", () => {
    createDownload(
      getDeckFilename("md"),
      elements.markdownInput.value,
      "text/markdown;charset=utf-8",
    );
  });

  elements.exportSessionButton.addEventListener("click", () => {
    createDownload(
      getDeckFilename("session.json"),
      JSON.stringify(getSessionPayload(), null, 2),
      "application/json;charset=utf-8",
    );
  });

  elements.exportPptxButton.addEventListener("click", async () => {
    if (!state.slides.length) {
      showToast(elements.exportPptxButton, "No slides");
      return;
    }

    elements.exportPptxButton.disabled = true;
    showToast(elements.exportPptxButton, "Exporting...");
    try {
      await exportDeckAsPptx(state.slides, getDeckFilename("pptx"));
      showToast(elements.exportPptxButton, "PPTX ready!");
    } catch {
      showToast(elements.exportPptxButton, "Export failed");
    } finally {
      elements.exportPptxButton.disabled = false;
    }
  });

  elements.printButton.addEventListener("click", () => {
    if (!state.slides.length) {
      showToast(elements.printButton, "No slides");
      return;
    }

    const printMarkup = state.slides
      .map(
        (slide) => `
          <article class="slide-stage print-slide" data-theme="${escapeAttribute(slide.theme)}">
            <div class="slide slide-layout-${slide.layout}" data-density="${slide.densityLabel}">
              ${slide.markup}
            </div>
          </article>`,
      )
      .join("");

    const printDeck = document.createElement("section");
    printDeck.className = "print-deck";
    printDeck.innerHTML = printMarkup;

    const cleanupPrintDeck = () => {
      printDeck.remove();
      document.body.classList.remove("printing-deck");
      window.removeEventListener("afterprint", cleanupPrintDeck);
    };

    document.body.append(printDeck);
    document.body.classList.add("printing-deck");
    window.addEventListener("afterprint", cleanupPrintDeck);
    window.print();
  });
}

/* ── Presentation Events ──────────────────────────────────────── */

function bindPresentationEvents() {
  elements.prevButton.addEventListener("click", () => {
    state.currentIndex = Math.max(0, state.currentIndex - 1);
    render();
  });

  elements.nextButton.addEventListener("click", () => {
    state.currentIndex = Math.min(
      state.slides.length - 1,
      state.currentIndex + 1,
    );
    render();
  });

  elements.presentButton.addEventListener("click", () => {
    if (document.body.classList.contains("presenting")) {
      exitPresentMode();
    } else {
      enterPresentMode();
    }
  });

  document.addEventListener("fullscreenchange", () => {
    if (
      !document.fullscreenElement &&
      document.body.classList.contains("presenting")
    ) {
      exitPresentMode();
    }
  });
}

/* ── Present Mode ────────────────────────────────────────────── */

function enterPresentMode() {
  document.body.classList.add("presenting");
  document.querySelector(".editor-panel")?.setAttribute("inert", "");
  document.querySelector(".top-bar")?.setAttribute("inert", "");
  document.querySelector(".slide-strip-wrap")?.setAttribute("inert", "");

  // Show exit hint
  const hint = document.createElement("div");
  hint.className = "present-hint";
  hint.textContent = "Press Esc to exit · ← → to navigate";
  document.body.appendChild(hint);
  hint.addEventListener("animationend", () => hint.remove());

  try {
    if (document.fullscreenElement !== document.documentElement) {
      document.documentElement.requestFullscreen();
    }
  } catch {}
}

function exitPresentMode() {
  document.body.classList.remove("presenting");
  document.querySelector(".editor-panel")?.removeAttribute("inert");
  document.querySelector(".top-bar")?.removeAttribute("inert");
  document.querySelector(".slide-strip-wrap")?.removeAttribute("inert");

  if (document.fullscreenElement) {
    document.exitFullscreen();
  }
}

/* ── Keyboard Shortcuts ──────────────────────────────────────── */

function bindKeyboardShortcuts() {
  window.addEventListener("keydown", (event) => {
    const isEditing = document.activeElement === elements.markdownInput;
    const isPresenting = document.body.classList.contains("presenting");

    // Present mode: handle everything
    if (isPresenting) {
      if (event.key === "Escape") {
        exitPresentMode();
        return;
      }
      if (event.key === "ArrowRight" || event.key === " ") {
        event.preventDefault();
        elements.nextButton.click();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        elements.prevButton.click();
        return;
      }
      return;
    }

    // Edit mode: skip if typing in textarea
    if (isEditing) return;

    if (event.key === "ArrowRight") {
      elements.nextButton.click();
    }
    if (event.key === "ArrowLeft") {
      elements.prevButton.click();
    }
  });
}

/* ── Speaker Notes Toggle ─────────────────────────────────────── */

function bindNotesToggle() {
  elements.notesToggle.setAttribute("aria-expanded", "false");
  elements.notesToggle.setAttribute("aria-controls", "speaker-notes");
  
  elements.notesToggle.addEventListener("click", () => {
    state.notesOpen = !state.notesOpen;
    elements.speakerNotes.hidden = !state.notesOpen;
    elements.notesToggle.setAttribute("aria-expanded", String(state.notesOpen));
    elements.notesToggle.parentElement.classList.toggle(
      "notes-open",
      state.notesOpen,
    );
  });
}

/* ── Help Toggle ──────────────────────────────────────────────── */

function bindHelpToggle() {
  elements.helpToggle.setAttribute("aria-expanded", "false");
  elements.helpToggle.setAttribute("aria-controls", "help-panel");
  
  elements.helpToggle.addEventListener("click", () => {
    state.helpOpen = !state.helpOpen;
    elements.helpPanel.hidden = !state.helpOpen;
    elements.helpToggle.setAttribute("aria-expanded", String(state.helpOpen));
  });
}

/* ── Drop Zone ────────────────────────────────────────────────── */

function bindDropZoneEvents() {
  let dragCounter = 0;

  elements.dropZone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    dragCounter++;
    elements.dropZone.classList.add("drag-over");
  });

  elements.dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
  });

  elements.dropZone.addEventListener("dragleave", (event) => {
    dragCounter--;
    if (dragCounter === 0) {
      elements.dropZone.classList.remove("drag-over");
    }
  });

  elements.dropZone.addEventListener("drop", async (event) => {
    dragCounter = 0;
    elements.dropZone.classList.remove("drag-over");
    const [file] = event.dataTransfer.files;
    await loadMarkdownFile(file);
  });
}

/* ── Toast Live Region ────────────────────────────────────────── */

function initToastLiveRegion() {
  const region = document.createElement("div");
  region.id = "toast-live";
  region.setAttribute("aria-live", "assertive");
  region.setAttribute("aria-atomic", "true");
  region.className = "sr-only";
  document.body.appendChild(region);
}

/* ── App Theme (Dark Mode) ───────────────────────────────────── */

function initAppTheme() {
  const saved = localStorage.getItem("mdppt-app-theme");
  if (saved) {
    document.documentElement.dataset.appTheme = saved;
  } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
    document.documentElement.dataset.appTheme = "dark";
  }

  // Add toggle button to top-bar-actions
  const actions = document.querySelector(".top-bar-actions");
  const spacer = actions.querySelector(".top-bar-spacer");
  
  const toggleBtn = document.createElement("button");
  toggleBtn.className = "btn btn-ghost";
  toggleBtn.type = "button";
  toggleBtn.id = "app-theme-toggle";
  toggleBtn.setAttribute("aria-label", "Toggle dark mode");
  toggleBtn.innerHTML = `<svg class="icon" viewBox="0 0 20 20" fill="currentColor">
      <path d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z"/>
  </svg>`;
  
  spacer.before(toggleBtn);
  
  toggleBtn.addEventListener("click", () => {
    const isDark = document.documentElement.dataset.appTheme === "dark";
    document.documentElement.dataset.appTheme = isDark ? "light" : "dark";
    localStorage.setItem("mdppt-app-theme", isDark ? "light" : "dark");
  });
}

/* ── Resize Handle ───────────────────────────────────────────── */

function initResizeHandle() {
  const handle = document.querySelector(".resize-handle");
  if (!handle) return;
  
  const mainContent = document.querySelector(".main-content");
  let isResizing = false;

  handle.addEventListener("mousedown", (e) => {
    isResizing = true;
    handle.classList.add("active");
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const newWidth = Math.max(280, Math.min(600, e.clientX));
    mainContent.style.gridTemplateColumns = newWidth + "px 5px 1fr";
  });

  document.addEventListener("mouseup", () => {
    if (isResizing) {
      isResizing = false;
      handle.classList.remove("active");
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
  });
}

/* ── Init ─────────────────────────────────────────────────────── */

function init() {
  initToastLiveRegion();
  initAppTheme();
  populateThemeSelect();
  initDropdowns();
  bindEditorEvents();
  bindExportEvents();
  bindPresentationEvents();
  bindKeyboardShortcuts();
  bindNotesToggle();
  bindHelpToggle();
  bindDropZoneEvents();
  initResizeHandle();
  restoreInitialSession();
  render();
}

init();
