import { sampleMarkdown, THEME_OPTIONS } from "./config.js?v=ui-41";
import {
  buildSlides,
  escapeAttribute,
  parseInlineMarkdown,
  stripInlineMarkdown,
} from "./markdown.js?v=ui-42";
import { exportDeckAsPptx } from "./pptx-export.js?v=ui-41";
import {
  buildSessionPayload,
  createDownload,
  readSessionFromStorage,
  readUrlState,
  slugify,
  updateUrlState,
  writeSessionToStorage,
} from "./session.js?v=ui-38";
import {
  createUploadController,
  shouldAcceptFileDrag,
} from "./upload-file.mjs?v=ui-50";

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
  exitPresentButton: document.querySelector("#exit-present"),
  appShell: document.querySelector(".app-shell"),
  openUpload: document.querySelector("#open-upload"),
  openUploadMenu: document.querySelector("#open-upload-menu"),
  uploadModal: document.querySelector("#upload-modal"),
  uploadDialog: document.querySelector("#upload-dialog"),
  uploadDropPanel: document.querySelector("#upload-drop-panel"),
  uploadDropzone: document.querySelector("#upload-dropzone"),
  uploadError: document.querySelector("#upload-error"),
  uploadLoadingPanel: document.querySelector("#upload-loading-panel"),
  uploadLoadingName: document.querySelector("#upload-loading-name"),
  uploadConfirmPanel: document.querySelector("#upload-confirm-panel"),
  uploadConfirmFile: document.querySelector("#upload-confirm-file"),
  uploadReplace: document.querySelector("#upload-replace"),
  uploadCancel: document.querySelector("#upload-cancel"),
  appToast: document.querySelector("#app-toast"),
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

const DEFAULT_TAB_TITLE = "Welcome to MD to PPT";

function getFirstDeckTitle() {
  for (const slide of state.slides) {
    const title = stripInlineMarkdown(slide.title);
    if (title && !/^Slide \d+$/.test(title)) {
      return title;
    }
  }
  return DEFAULT_TAB_TITLE;
}

function syncDocumentTitle() {
  document.title = getFirstDeckTitle();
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
        <p>Write markdown, or jump in with a sample. Split slides with <code>---</code>.</p>
        <div class="empty-actions">
          <button class="btn btn-primary" type="button" data-empty-load-sample>
            Load sample
          </button>
          <button class="btn" type="button" data-empty-upload>Upload <code>.md</code></button>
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

function themeChromeMarkup(theme) {
  if (theme !== "hypepedia") {
    return "";
  }

  return `<div class="hypepedia-chrome" aria-hidden="true">
    <p class="hypepedia-chrome-brand"><strong>Hypefast</strong> Indonesia</p>
    <p class="hypepedia-chrome-tagline">Building <strong>Brands</strong> of Tomorrow</p>
  </div>`;
}

function renderEmptyStage() {
  elements.slideStage.innerHTML = `${themeChromeMarkup(state.globalTheme)}${getOnboardingMarkup()}`;
  elements.slidePosition.textContent = "0 / 0";
  elements.slideStage.dataset.theme = state.globalTheme;
  updateSpeakerNotes(null);
  elements.prevButton.disabled = true;
  elements.nextButton.disabled = true;
}

function slideFrameAttributes(slide) {
  return `class="slide slide-layout-${slide.layout}" data-density="${escapeAttribute(slide.densityLabel)}" data-align="${escapeAttribute(slide.align)}" data-position="${escapeAttribute(slide.position)}"`;
}

function renderStage() {
  if (!state.slides.length) {
    renderEmptyStage();
    return;
  }

  const slide = state.slides[state.currentIndex];
  elements.slideStage.dataset.theme = slide.theme;
  elements.slideStage.innerHTML = `${themeChromeMarkup(slide.theme)}<div ${slideFrameAttributes(slide)}>${slide.markup}</div>`;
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

  diagrams.forEach((diagram) => diagram.setAttribute("data-loading", ""));

  try {
    const mermaid = await import(
      "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"
    );
    const presenting = document.body.classList.contains("presenting");
    const isDarkTheme = container.dataset.theme === "nocturne";
    mermaid.default.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      fontFamily: "Figtree, sans-serif",
      flowchart: {
        htmlLabels: false,
        curve: "basis",
        padding: presenting ? 22 : 14,
        nodeSpacing: presenting ? 52 : 36,
        rankSpacing: presenting ? 60 : 40,
        useMaxWidth: true,
      },
      themeVariables: isDarkTheme
        ? {
            fontFamily: "Figtree, sans-serif",
            fontSize: presenting ? "22px" : "16px",
            background: "transparent",
            primaryColor: "#252d44",
            primaryTextColor: "#f4f6ff",
            primaryBorderColor: "#c4b8ff",
            lineColor: "#d0d6ea",
            secondaryColor: "#252d44",
            tertiaryColor: "#1a2033",
            nodeTextColor: "#f4f6ff",
            mainBkg: "#252d44",
            clusterBkg: "#222a40",
            clusterBorder: "#c4b8ff",
            titleColor: "#f4f6ff",
            edgeLabelBackground: "#1a2033",
            actorBkg: "#252d44",
            actorTextColor: "#f4f6ff",
            actorBorder: "#c4b8ff",
            labelTextColor: "#f4f6ff",
          }
        : {
            fontFamily: "Figtree, sans-serif",
            fontSize: presenting ? "22px" : "16px",
            background: "transparent",
            primaryColor: "transparent",
            primaryTextColor: "#221f1a",
            primaryBorderColor: "#d7643b",
            lineColor: "#8a8279",
            secondaryColor: "#f3efe7",
            tertiaryColor: "transparent",
            nodeTextColor: "#221f1a",
          },
    });
    await mermaid.default.run({ nodes: diagrams });
  } catch {
    diagrams.forEach((diagram) => {
      diagram.removeAttribute("data-loading");
      diagram.classList.add("mermaid-fallback");
    });
  }

  diagrams.forEach((diagram) => diagram.removeAttribute("data-loading"));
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

  if (!state.slides.length) {
    const empty = document.createElement("p");
    empty.className = "slide-strip-empty";
    empty.textContent = "No slides yet";
    elements.slideStrip.appendChild(empty);
    return;
  }

  state.slides.forEach((slide, index) => {
    const slideCard =
      elements.slideCardTemplate.content.firstElementChild.cloneNode(true);
    const thumbStage = slideCard.querySelector(".slide-thumb-stage");
    const isActive = index === state.currentIndex;

    thumbStage.dataset.theme = slide.theme;
    thumbStage.innerHTML = `${themeChromeMarkup(slide.theme)}<div ${slideFrameAttributes(slide)}>${slide.markup}</div>`;
    thumbStage.querySelectorAll(".mermaid").forEach((diagram) => {
      diagram.remove();
    });

    slideCard.querySelector(".slide-thumb-index").textContent = String(
      index + 1,
    );
    slideCard.classList.toggle("active", isActive);
    slideCard.dataset.theme = slide.theme;
    slideCard.dataset.layout = slide.layout;
    slideCard.dataset.density = slide.densityLabel;
    slideCard.setAttribute(
      "aria-label",
      `Slide ${index + 1}: ${slide.title}`,
    );
    slideCard.setAttribute("aria-current", isActive ? "true" : "false");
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
  syncDocumentTitle();
  window.requestAnimationFrame(syncActiveThumbIntoView);
  writeSessionToStorage(getSessionPayload());
  updateUrlState(state);
}

/* ── File Loading ─────────────────────────────────────────────── */

function applyMarkdownText(text) {
  elements.markdownInput.value = text;
  state.currentIndex = 0;
  render();
  setMobileView("preview");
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

function sampleMermaidIndex() {
  const index = buildSlides(sampleMarkdown, "warm").findIndex(
    (slide) =>
      slide.markup.includes('class="mermaid"') || /mermaid/i.test(slide.title),
  );
  return index >= 0 ? index : 0;
}

function isStaleBundledSample(markdown) {
  if (typeof markdown !== "string" || !markdown) {
    return false;
  }

  return (
    markdown.includes("1557683316-973673baf926") ||
    markdown.includes("![Abstract gradients]") ||
    markdown.includes("![Soft color gradients]") ||
    markdown.includes("# Full bleed\n") ||
    markdown.includes("Keep the same Hypepedia background treatment") ||
    markdown.includes("A[Markdown] --> B[Preview]") ||
    markdown.includes("layout: quote\ntheme: hypepedia") ||
    markdown.includes("theme: warm\n\n# MD to PPT")
  );
}

function restoreInitialSession() {
  const storedSession = readSessionFromStorage();
  const urlState = readUrlState();
  const shouldLoadSample =
    urlState.forceSample || isStaleBundledSample(storedSession?.markdown);

  applySession(
    shouldLoadSample
      ? {
          markdown: sampleMarkdown,
          globalTheme: getValidTheme(storedSession?.globalTheme),
          currentIndex: sampleMermaidIndex(),
        }
      : storedSession || {
          markdown: "",
          globalTheme: "warm",
          currentIndex: 0,
        },
  );

  if (!shouldLoadSample && urlState.theme) {
    state.globalTheme = getValidTheme(urlState.theme);
    syncThemeSelect();
  }

  if (!shouldLoadSample && Number.isInteger(urlState.slideIndex)) {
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
      currentIndex: sampleMermaidIndex(),
    });
    render();
    setMobileView("preview");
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

  elements.printButton.addEventListener("click", async () => {
    if (!state.slides.length) {
      showToast(elements.printButton, "No slides");
      return;
    }

    const printMarkup = state.slides
      .map(
        (slide) => `
          <article class="slide-stage print-slide" data-theme="${escapeAttribute(slide.theme)}">
            ${themeChromeMarkup(slide.theme)}
            <div ${slideFrameAttributes(slide)}>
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
    for (const slideEl of printDeck.querySelectorAll(".print-slide")) {
      await renderMermaidDiagrams(slideEl);
    }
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

  elements.exitPresentButton?.addEventListener("click", () => {
    exitPresentMode();
  });

  document.addEventListener("fullscreenchange", () => {
    const isPresenting = document.body.classList.contains("presenting");
    if (!document.fullscreenElement && isPresenting) {
      exitPresentMode();
      return;
    }
    if (document.fullscreenElement && isPresenting) {
      refreshPresentedStage();
    }
  });
}

/* ── Present Mode ────────────────────────────────────────────── */

function refreshPresentedStage() {
  window.requestAnimationFrame(() => {
    renderStage();
  });
}

function enterPresentMode() {
  document.body.classList.add("presenting");
  document.querySelector(".editor-panel")?.setAttribute("inert", "");
  document.querySelector(".top-bar")?.setAttribute("inert", "");
  document.querySelector(".slide-strip-wrap")?.setAttribute("inert", "");
  document.querySelector(".mobile-view-tabs")?.setAttribute("inert", "");
  refreshPresentedStage();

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
  document.querySelector(".mobile-view-tabs")?.removeAttribute("inert");

  if (document.fullscreenElement) {
    document.exitFullscreen();
  }

  refreshPresentedStage();
}

/* ── Keyboard Shortcuts ──────────────────────────────────────── */

function isOpenMarkdownShortcut(event) {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === "o"
  );
}

function bindKeyboardShortcuts() {
  window.addEventListener("keydown", (event) => {
    if (isOpenMarkdownShortcut(event)) {
      event.preventDefault();
      if (!event.repeat) {
        openUploadModal();
      }
      return;
    }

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

/* ── Empty Stage Actions ──────────────────────────────────────── */

function bindEmptyStageActions() {
  elements.slideStage.addEventListener("click", (event) => {
    if (event.target.closest("[data-empty-load-sample]")) {
      elements.loadSampleButton.click();
    }
    const uploadButton = event.target.closest("[data-empty-upload]");
    if (uploadButton) {
      openUploadModal(uploadButton);
    }
  });
}

/* ── Mobile Workspace Tabs ────────────────────────────────────── */

function setMobileView(view) {
  const nextView = view === "editor" ? "editor" : "preview";
  elements.appShell.dataset.mobileView = nextView;
  document.querySelectorAll("[data-mobile-view-tab]").forEach((tab) => {
    tab.setAttribute(
      "aria-pressed",
      String(tab.dataset.mobileViewTab === nextView),
    );
  });
}

function initMobileViewTabs() {
  document.querySelectorAll("[data-mobile-view-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      setMobileView(tab.dataset.mobileViewTab);
    });
  });
  setMobileView("preview");
}

/* ── Upload modal ─────────────────────────────────────────────── */

let openUploadModal = () => {};
let toastTimer = 0;
let focusedUploadMode = null;
let lastUploadFocus = null;
let suppressDropzoneClick = false;
let internalFileDrag = false;

function announceStatus(message) {
  const toast = elements.appToast;
  if (!toast || !message) return;
  window.clearTimeout(toastTimer);
  toast.hidden = true;
  toast.textContent = "";
  window.requestAnimationFrame(() => {
    toast.hidden = false;
    toast.textContent = message;
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 4000);
  });
}

async function readMarkdownFile(file) {
  if (!file || typeof file.text !== "function") {
    throw new Error("unreadable");
  }
  const text = await file.text();
  if (typeof text !== "string") {
    throw new Error("unreadable");
  }
  return text;
}

function getUploadFocusable() {
  return [...elements.uploadDialog.querySelectorAll("button, [href], input, select, textarea")].filter(
    (element) => {
      if (element.disabled) return false;
      if (element.tabIndex < 0) return false;
      if (element.closest("[hidden]")) return false;
      return true;
    },
  );
}

function focusUploadMode(mode) {
  if (focusedUploadMode === mode) return;
  focusedUploadMode = mode;
  if (mode === "confirm") {
    elements.uploadCancel.focus();
  } else if (mode === "loading") {
    elements.uploadDialog.querySelector("[data-upload-close]").focus();
  } else {
    elements.uploadDropzone.focus();
  }
}

function syncUploadView(uploadState, { closeOnSuccess = false } = {}) {
  const busy = uploadState.mode === "loading";
  elements.uploadDialog.setAttribute("aria-busy", String(busy));
  elements.uploadDropPanel.hidden =
    uploadState.mode === "confirm" || uploadState.mode === "loading";
  elements.uploadLoadingPanel.hidden = !busy;
  elements.uploadConfirmPanel.hidden = uploadState.mode !== "confirm";
  elements.uploadLoadingName.textContent = uploadState.loadingName || "";
  elements.uploadConfirmFile.textContent = uploadState.pendingName || "";

  if (uploadState.mode === "error" && uploadState.error) {
    elements.uploadError.hidden = true;
    elements.uploadError.textContent = "";
    elements.uploadError.hidden = false;
    elements.uploadError.textContent = uploadState.error.message;
  } else {
    elements.uploadError.hidden = true;
    elements.uploadError.textContent = "";
  }

  if (uploadState.mode === "success" && closeOnSuccess) {
    closeUploadModal();
    return;
  }

  if (!elements.uploadModal.hidden) {
    focusUploadMode(uploadState.mode);
  }
}

function closeUploadModal() {
  if (elements.uploadModal.hidden) return;
  uploadController.abort();
  elements.uploadModal.hidden = true;
  elements.appShell.inert = false;
  if (elements.exitPresentButton) elements.exitPresentButton.inert = false;
  elements.openUpload.setAttribute("aria-expanded", "false");
  elements.uploadDropzone.classList.remove("is-dragover");
  focusedUploadMode = null;

  const candidate =
    lastUploadFocus && document.contains(lastUploadFocus)
      ? lastUploadFocus
      : elements.openUpload;
  const blocked = candidate.closest?.("[inert]");
  const fallback = document.body.classList.contains("presenting")
    ? elements.exitPresentButton || elements.openUpload
    : elements.openUpload;
  (blocked ? fallback : candidate).focus();
}

function bindUploadModal() {
  openUploadModal = (opener) => {
    if (!elements.uploadModal.hidden) {
      focusedUploadMode = null;
      focusUploadMode(uploadController.getState().mode);
      return;
    }

    const explicit = opener instanceof HTMLElement ? opener : null;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lastUploadFocus = explicit || active || elements.openUpload;
    uploadController.abort();
    focusedUploadMode = null;
    elements.uploadModal.hidden = false;
    elements.appShell.inert = true;
    if (elements.exitPresentButton) elements.exitPresentButton.inert = true;
    elements.openUpload.setAttribute("aria-expanded", "true");
    elements.uploadDropzone.classList.remove("is-dragover");
    syncUploadView(uploadController.getState());
  };

  const ingestMarkdownFile = async (file, opener) => {
    if (!file) return;
    elements.uploadDropzone.classList.remove("is-dragover");
    if (elements.uploadModal.hidden) openUploadModal(opener);
    const uploadState = await uploadController.receiveFile(file);
    syncUploadView(uploadState, { closeOnSuccess: true });
  };

  elements.openUpload.addEventListener("click", () => {
    openUploadModal(elements.openUpload);
  });

  elements.openUploadMenu.addEventListener("click", () => {
    openUploadModal(elements.openUploadMenu);
  });

  elements.uploadModal.addEventListener("click", (event) => {
    if (event.target.closest("[data-upload-close]")) closeUploadModal();
  });

  elements.uploadDropzone.addEventListener("click", () => {
    if (suppressDropzoneClick || uploadController.getState().mode === "loading") {
      suppressDropzoneClick = false;
      return;
    }
    elements.fileInput.click();
  });

  elements.fileInput.addEventListener("change", () => {
    const [file] = elements.fileInput.files || [];
    elements.fileInput.value = "";
    if (!file) {
      if (!elements.uploadModal.hidden) elements.uploadDropzone.focus();
      return;
    }
    ingestMarkdownFile(file).finally(() => {
      if (document.activeElement !== elements.fileInput) return;
      if (elements.uploadModal.hidden) {
        const back =
          lastUploadFocus && document.contains(lastUploadFocus)
            ? lastUploadFocus
            : elements.openUpload;
        back.focus();
        return;
      }
      focusedUploadMode = null;
      focusUploadMode(uploadController.getState().mode);
    });
  });

  elements.uploadCancel.addEventListener("click", () => {
    focusedUploadMode = null;
    syncUploadView(uploadController.cancelReplace());
  });

  elements.uploadReplace.addEventListener("click", () => {
    uploadController.commit().then((uploadState) => {
      syncUploadView(uploadState, { closeOnSuccess: true });
    });
  });

  window.addEventListener(
    "keydown",
    (event) => {
      if (elements.uploadModal.hidden) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeUploadModal();
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = getUploadFocusable();
      if (!focusable.length) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !elements.uploadDialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !elements.uploadDialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    },
    true,
  );

  // External file drops are accepted anywhere in the window. Drags that start
  // inside the page set internalFileDrag and are ignored, so editor text
  // drags keep native behavior. The highlight tracks dragover on the open
  // dropzone only — a full-window overlay flickers as the pointer crosses children.
  document.addEventListener(
    "dragstart",
    () => {
      internalFileDrag = true;
    },
    true,
  );

  document.addEventListener("dragend", () => {
    internalFileDrag = false;
    elements.uploadDropzone.classList.remove("is-dragover");
  });

  document.addEventListener(
    "dragover",
    (event) => {
      if (
        !shouldAcceptFileDrag({
          types: event.dataTransfer?.types,
          internalDrag: internalFileDrag,
        })
      ) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      if (elements.uploadModal.hidden) return;
      const over =
        event.target instanceof Element &&
        Boolean(event.target.closest("#upload-dropzone"));
      elements.uploadDropzone.classList.toggle("is-dragover", over);
    },
    true,
  );

  document.addEventListener("dragleave", (event) => {
    if (event.target === document.documentElement && event.relatedTarget == null) {
      elements.uploadDropzone.classList.remove("is-dragover");
    }
  });

  document.addEventListener(
    "drop",
    (event) => {
      const accept = shouldAcceptFileDrag({
        types: event.dataTransfer?.types,
        internalDrag: internalFileDrag,
      });
      internalFileDrag = false;
      elements.uploadDropzone.classList.remove("is-dragover");
      if (!accept) return;
      event.preventDefault();
      suppressDropzoneClick = true;
      window.setTimeout(() => {
        suppressDropzoneClick = false;
      }, 100);
      const opener = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : elements.openUpload;
      const [file] = event.dataTransfer.files || [];
      ingestMarkdownFile(file, opener);
    },
    true,
  );
}

const uploadController = createUploadController({
  getEditorValue: () => elements.markdownInput.value,
  applyMarkdown: applyMarkdownText,
  readFile: readMarkdownFile,
  announce: announceStatus,
  onState: (uploadState) => syncUploadView(uploadState),
  yieldToPaint: () =>
    new Promise((resolve) => {
      window.requestAnimationFrame(() => resolve());
    }),
});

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
  bindEmptyStageActions();
  initMobileViewTabs();
  bindUploadModal();
  initResizeHandle();
  restoreInitialSession();
  render();
}

init();
