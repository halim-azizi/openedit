import { PDFArray, PDFName, PDFPage, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { PdfUserSpaceBox } from '../models/pdf.models';

type Matrix6 = [number, number, number, number, number, number];

interface StreamToken {
  type: 'number' | 'string' | 'hex' | 'name' | 'array' | 'dict' | 'operator';
  raw: string;
  start: number;
  end: number;
  numValue?: number;
}

export interface TargetTextStripBox {
  id: string;
  pdfBox: PdfUserSpaceBox;
}

interface GraphicsState {
  ctm: Matrix6;
  leading: number;
}

const IDENTITY_MATRIX: Matrix6 = [1, 0, 0, 1, 0, 0];

function multiplyMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  // PostScript / PDF row-vector concatenation: p' = p * m2 * m1
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a2 * a1 + b2 * c1,
    a2 * b1 + b2 * d1,
    c2 * a1 + d2 * c1,
    c2 * b1 + d2 * d1,
    e2 * a1 + f2 * c1 + e1,
    e2 * b1 + f2 * d1 + f1,
  ];
}

function applyPoint(m: Matrix6, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return out;
}

function latin1ToBytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0';
}

function isDelimiter(ch: string): boolean {
  return (
    ch === '(' ||
    ch === ')' ||
    ch === '<' ||
    ch === '>' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === '/' ||
    ch === '%'
  );
}

/**
 * Tokenizes a decoded PDF content stream while preserving exact character offsets.
 * Returns null if an unsupported/ambiguous construct (such as inline binary images) is encountered.
 */
function tokenizeContentStream(src: string): StreamToken[] | null {
  const tokens: StreamToken[] = [];
  const len = src.length;
  let i = 0;

  while (i < len) {
    // Skip whitespace & comments
    while (i < len) {
      if (isWhitespace(src[i])) {
        i++;
      } else if (src[i] === '%') {
        while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
      } else {
        break;
      }
    }
    if (i >= len) break;

    const start = i;
    const ch = src[i];

    // Literal string (...) with balanced parentheses & backslash escapes
    if (ch === '(') {
      i++;
      let depth = 1;
      while (i < len && depth > 0) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      tokens.push({ type: 'string', raw: src.slice(start, i), start, end: i });
      continue;
    }

    // Dictionary <<...>> or Hex string <...>
    if (ch === '<') {
      if (src[i + 1] === '<') {
        i += 2;
        let depth = 1;
        while (i < len && depth > 0) {
          if (src[i] === '<' && src[i + 1] === '<') {
            depth++;
            i += 2;
          } else if (src[i] === '>' && src[i + 1] === '>') {
            depth--;
            i += 2;
          } else if (src[i] === '(') {
            i++;
            let pDepth = 1;
            while (i < len && pDepth > 0) {
              if (src[i] === '\\') {
                i += 2;
                continue;
              }
              if (src[i] === '(') pDepth++;
              else if (src[i] === ')') pDepth--;
              i++;
            }
          } else {
            i++;
          }
        }
        tokens.push({ type: 'dict', raw: src.slice(start, i), start, end: i });
      } else {
        i++;
        while (i < len && src[i] !== '>') i++;
        if (i < len) i++;
        tokens.push({ type: 'hex', raw: src.slice(start, i), start, end: i });
      }
      continue;
    }

    // Array [...] (used by TJ operator)
    if (ch === '[') {
      i++;
      let depth = 1;
      while (i < len && depth > 0) {
        if (src[i] === '(') {
          i++;
          let pDepth = 1;
          while (i < len && pDepth > 0) {
            if (src[i] === '\\') {
              i += 2;
              continue;
            }
            if (src[i] === '(') pDepth++;
            else if (src[i] === ')') pDepth--;
            i++;
          }
          continue;
        }
        if (src[i] === '[') depth++;
        else if (src[i] === ']') depth--;
        i++;
      }
      tokens.push({ type: 'array', raw: src.slice(start, i), start, end: i });
      continue;
    }

    // Name /...
    if (ch === '/') {
      i++;
      while (i < len && !isWhitespace(src[i]) && !isDelimiter(src[i])) i++;
      tokens.push({ type: 'name', raw: src.slice(start, i), start, end: i });
      continue;
    }

    // Regular token (number or operator)
    while (i < len && !isWhitespace(src[i]) && !isDelimiter(src[i])) i++;
    const raw = src.slice(start, i);

    // Abort safely on inline binary images to avoid ever corrupting binary data
    if (raw === 'BI' || raw === 'ID') {
      return null;
    }

    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)) {
      tokens.push({ type: 'number', raw, start, end: i, numValue: Number(raw) });
    } else {
      tokens.push({ type: 'operator', raw, start, end: i });
    }
  }

  return tokens;
}

function findMatchingTargets(
  x: number,
  y: number,
  targets: TargetTextStripBox[],
): TargetTextStripBox[] {
  const matched: TargetTextStripBox[] = [];
  for (const target of targets) {
    const b = target.pdfBox;
    const xPadLeft = Math.max(4, b.fontSizePt * 0.4);
    const xPadRight = Math.max(3, b.fontSizePt * 0.25);
    const yTol = Math.max(3.5, b.fontSizePt * 0.45);
    const inX = x >= b.x - xPadLeft && x <= b.x + b.width + xPadRight;
    const inY = Math.abs(y - b.baselineY) <= yTol;
    if (inX && inY) {
      matched.push(target);
    }
  }
  return matched;
}

/**
 * Strips text-drawing operators (Tj, TJ, ', ") whose user-space baseline anchor falls inside
 * any target box, while preserving all graphics/text-matrix positioning operators so surrounding
 * text stays pixel-identical.
 */
export function stripTextOperatorsFromStream(
  streamText: string,
  targets: TargetTextStripBox[],
): { updatedText: string; matchedIds: Set<string>; modified: boolean } {
  const matchedIds = new Set<string>();
  if (targets.length === 0) {
    return { updatedText: streamText, matchedIds, modified: false };
  }

  const tokens = tokenizeContentStream(streamText);
  if (!tokens) {
    return { updatedText: streamText, matchedIds, modified: false };
  }

  const stateStack: GraphicsState[] = [];
  let ctm: Matrix6 = [...IDENTITY_MATRIX];
  let leading = 0;

  let inText = false;
  let tm: Matrix6 = [...IDENTITY_MATRIX];
  let tlm: Matrix6 = [...IDENTITY_MATRIX];

  const operands: StreamToken[] = [];
  const edits: { start: number; end: number; replacement: string }[] = [];

  for (const tok of tokens) {
    if (tok.type !== 'operator') {
      operands.push(tok);
      continue;
    }

    const op = tok.raw;

    switch (op) {
      case 'q': {
        stateStack.push({ ctm: [...ctm], leading });
        break;
      }
      case 'Q': {
        const prev = stateStack.pop();
        if (prev) {
          ctm = prev.ctm;
          leading = prev.leading;
        }
        break;
      }
      case 'cm': {
        if (operands.length >= 6) {
          const vals = operands.slice(-6).map((o) => o.numValue ?? 0);
          ctm = multiplyMatrix(ctm, [vals[0], vals[1], vals[2], vals[3], vals[4], vals[5]]);
        }
        break;
      }
      case 'BT': {
        inText = true;
        tm = [...IDENTITY_MATRIX];
        tlm = [...IDENTITY_MATRIX];
        break;
      }
      case 'ET': {
        inText = false;
        break;
      }
      case 'Tm': {
        if (inText && operands.length >= 6) {
          const vals = operands.slice(-6).map((o) => o.numValue ?? 0);
          tm = [vals[0], vals[1], vals[2], vals[3], vals[4], vals[5]];
          tlm = [...tm];
        }
        break;
      }
      case 'Td': {
        if (inText && operands.length >= 2) {
          const tx = operands[operands.length - 2].numValue ?? 0;
          const ty = operands[operands.length - 1].numValue ?? 0;
          tlm = multiplyMatrix(tlm, [1, 0, 0, 1, tx, ty]);
          tm = [...tlm];
        }
        break;
      }
      case 'TD': {
        if (inText && operands.length >= 2) {
          const tx = operands[operands.length - 2].numValue ?? 0;
          const ty = operands[operands.length - 1].numValue ?? 0;
          leading = -ty;
          tlm = multiplyMatrix(tlm, [1, 0, 0, 1, tx, ty]);
          tm = [...tlm];
        }
        break;
      }
      case 'TL': {
        if (operands.length >= 1) {
          leading = operands[operands.length - 1].numValue ?? leading;
        }
        break;
      }
      case 'T*': {
        if (inText) {
          tlm = multiplyMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tm = [...tlm];
        }
        break;
      }
      case 'Tj':
      case 'TJ': {
        if (inText && operands.length >= 1) {
          const combined = multiplyMatrix(ctm, tm);
          const pos = applyPoint(combined, 0, 0);
          const hits = findMatchingTargets(pos.x, pos.y, targets);
          if (hits.length > 0) {
            hits.forEach((h) => matchedIds.add(h.id));
            const argTok = operands[operands.length - 1];
            edits.push({ start: argTok.start, end: tok.end, replacement: '' });
          }
        }
        break;
      }
      case "'": {
        if (inText && operands.length >= 1) {
          tlm = multiplyMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tm = [...tlm];
          const combined = multiplyMatrix(ctm, tm);
          const pos = applyPoint(combined, 0, 0);
          const hits = findMatchingTargets(pos.x, pos.y, targets);
          if (hits.length > 0) {
            hits.forEach((h) => matchedIds.add(h.id));
            const argTok = operands[operands.length - 1];
            edits.push({ start: argTok.start, end: tok.end, replacement: 'T*' });
          }
        }
        break;
      }
      case '"': {
        if (inText && operands.length >= 3) {
          tlm = multiplyMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tm = [...tlm];
          const combined = multiplyMatrix(ctm, tm);
          const pos = applyPoint(combined, 0, 0);
          const hits = findMatchingTargets(pos.x, pos.y, targets);
          if (hits.length > 0) {
            hits.forEach((h) => matchedIds.add(h.id));
            const awTok = operands[operands.length - 3];
            const acTok = operands[operands.length - 2];
            edits.push({
              start: awTok.start,
              end: tok.end,
              replacement: `${awTok.raw} Tw ${acTok.raw} Tc T*`,
            });
          }
        }
        break;
      }
      default:
        break;
    }

    operands.length = 0;
  }

  if (edits.length === 0) {
    return { updatedText: streamText, matchedIds, modified: false };
  }

  // Apply replacements from end to start so offsets remain exact
  let result = streamText;
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    result = result.slice(0, e.start) + e.replacement + result.slice(e.end);
  }

  return { updatedText: result, matchedIds, modified: true };
}

/**
 * Strips original PDF text-drawing operators on `pdfPage` for any target bounding boxes.
 * Returns the set of target IDs whose underlying PDF text operators were genuinely removed.
 * Never throws or corrupts the page if a stream uses an unsupported filter or structure.
 */
export function stripTextInBoxesFromPage(
  pdfPage: PDFPage,
  targets: TargetTextStripBox[],
): Set<string> {
  const strippedIds = new Set<string>();
  if (targets.length === 0) return strippedIds;

  try {
    const context = pdfPage.doc.context;
    const contentsEntry = pdfPage.node.get(PDFName.of('Contents'));
    if (!contentsEntry) return strippedIds;

    const resolved = context.lookup(contentsEntry);

    if (resolved instanceof PDFRawStream) {
      let decodedBytes: Uint8Array;
      try {
        decodedBytes = decodePDFRawStream(resolved).decode();
      } catch {
        return strippedIds;
      }

      const decodedText = bytesToLatin1(decodedBytes);
      const { updatedText, matchedIds, modified } = stripTextOperatorsFromStream(
        decodedText,
        targets,
      );
      matchedIds.forEach((id) => strippedIds.add(id));

      if (modified) {
        const newRef = context.register(context.flateStream(latin1ToBytes(updatedText)));
        pdfPage.node.set(PDFName.of('Contents'), newRef);
      }
      return strippedIds;
    }

    if (resolved instanceof PDFArray) {
      let anyModified = false;
      const updatedArray = PDFArray.withContext(context);
      for (let i = 0; i < resolved.size(); i++) {
        const item = resolved.get(i);
        const looked = context.lookup(item);
        if (!(looked instanceof PDFRawStream)) {
          updatedArray.push(item);
          continue;
        }
        let decodedBytes: Uint8Array;
        try {
          decodedBytes = decodePDFRawStream(looked).decode();
        } catch {
          updatedArray.push(item);
          continue;
        }
        const decodedText = bytesToLatin1(decodedBytes);
        const { updatedText, matchedIds, modified } = stripTextOperatorsFromStream(
          decodedText,
          targets,
        );
        matchedIds.forEach((id) => strippedIds.add(id));
        if (modified) {
          anyModified = true;
          updatedArray.push(context.register(context.flateStream(latin1ToBytes(updatedText))));
        } else {
          updatedArray.push(item);
        }
      }
      if (anyModified) {
        pdfPage.node.set(PDFName.of('Contents'), updatedArray);
      }
    }
  } catch {
    // Graceful fallback: caller uses visual background patch if stream stripping did not succeed
  }

  return strippedIds;
}
