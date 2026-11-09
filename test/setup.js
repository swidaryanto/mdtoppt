import PptxGenJS from "pptxgenjs";

// The browser modules read `window` for URL checks and the PPTX library.
// Point them at the real PptxGenJS package so export tests stay offline.
globalThis.window = {
  location: { href: "https://mdtoppt.test/app" },
  PptxGenJS,
};
