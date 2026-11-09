import { inflateRawSync } from "node:zlib";

function decodeXml(value) {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

export function readPptx(buffer) {
  if (buffer.length < 22 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error("PPTX export did not write a zip file");
  }

  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) {
    throw new Error("PPTX zip is missing its central directory");
  }

  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const files = new Map();

  for (let index = 0; index < count; index += 1) {
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;

    if (!data) {
      throw new Error(`Unsupported zip method ${method} for ${name}`);
    }

    files.set(name, data);
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return files;
}

function numberedEntries(files, pattern) {
  return [...files.keys()]
    .filter((name) => pattern.test(name))
    .sort((left, right) => Number(left.match(/(\d+)\.xml$/)[1]) - Number(right.match(/(\d+)\.xml$/)[1]));
}

export function slideNames(files) {
  return numberedEntries(files, /^ppt\/slides\/slide\d+\.xml$/);
}

export function notesNames(files) {
  return numberedEntries(files, /^ppt\/notesSlides\/notesSlide\d+\.xml$/);
}

export function xmlText(file) {
  const source = Buffer.isBuffer(file) ? file.toString("utf8") : String(file);
  return [...source.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)].map((match) => decodeXml(match[1])).join("\n");
}

export function xmlDocument(file) {
  return Buffer.isBuffer(file) ? file.toString("utf8") : String(file);
}
