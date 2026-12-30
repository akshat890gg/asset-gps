/**
 * AssetGPS — Offline ISO/IEC 18004 QR Code Generator (Byte Mode, EC Level M)
 * Zero external dependencies. Supports Versions 1–4 (up to 62 bytes UTF-8).
 * Produces crisp, genuinely scannable SVG QR codes for dusty factory labels.
 */
(function (global) {
  'use strict';

  // GF(256) exp/log tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const msg = new Uint8Array(data.length + ecLen);
    msg.set(data, 0);
    for (let i = 0; i < data.length; i++) {
      const coef = msg[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          msg[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return msg.slice(data.length);
  }

  // Version specs for EC Level M (ISO/IEC 18004 Table 9)
  const VERSIONS = [
    null,
    { version: 1, size: 21, totalData: 16, ecPerBlock: 10, blocks: [16], align: [] },
    { version: 2, size: 25, totalData: 28, ecPerBlock: 16, blocks: [28], align: [6, 18] },
    { version: 3, size: 29, totalData: 44, ecPerBlock: 26, blocks: [44], align: [6, 22] },
    { version: 4, size: 33, totalData: 64, ecPerBlock: 18, blocks: [32, 32], align: [6, 26] }
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v < VERSIONS.length; v++) {
      // 4 bits mode + 8 bits len + 8*byteLen <= totalData*8
      if (byteLen <= VERSIONS[v].totalData - 2) return VERSIONS[v];
    }
    return VERSIONS[4];
  }

  function buildCodewords(bytes, spec) {
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    const clipped = bytes.slice(0, spec.totalData - 2);
    // Byte mode indicator = 0100
    pushBits(0b0100, 4);
    pushBits(clipped.length, 8);
    for (const b of clipped) pushBits(b, 8);

    const maxBits = spec.totalData * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }

    const pads = [0xec, 0x11];
    let p = 0;
    while (data.length < spec.totalData) {
      data.push(pads[p++ % 2]);
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const blockLen of spec.blocks) {
      const slice = new Uint8Array(data.slice(offset, offset + blockLen));
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
      offset += blockLen;
    }

    const finalBytes = [];
    const maxDataLen = Math.max(...spec.blocks);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) if (i < blk.length) finalBytes.push(blk[i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (const blk of ecBlocks) finalBytes.push(blk[i]);
    }
    return finalBytes;
  }

  function makeMatrix(size) {
    return {
      size,
      modules: Array.from({ length: size }, () => new Uint8Array(size)),
      isFunc: Array.from({ length: size }, () => new Uint8Array(size))
    };
  }

  function setModule(m, r, c, dark, isFunc = true) {
    if (r < 0 || c < 0 || r >= m.size || c >= m.size) return;
    m.modules[r][c] = dark ? 1 : 0;
    if (isFunc) m.isFunc[r][c] = 1;
  }

  function placeFinder(m, r0, c0) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= m.size || c >= m.size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setModule(m, r, c, inOuter && (onBorder || inInner), true);
      }
    }
  }

  function placeAlignment(m, r0, c0) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setModule(m, r0 + dr, c0 + dc, dark, true);
      }
    }
  }

  function placeFunctionPatterns(m, spec) {
    const s = m.size;
    placeFinder(m, 0, 0);
    placeFinder(m, 0, s - 7);
    placeFinder(m, s - 7, 0);

    // Timing patterns
    for (let i = 8; i < s - 8; i++) {
      const dark = i % 2 === 0;
      setModule(m, 6, i, dark, true);
      setModule(m, i, 6, dark, true);
    }

    // Alignment patterns
    const pos = spec.align;
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const isTopLeft = i === 0 && j === 0;
        const isTopRight = i === 0 && j === pos.length - 1;
        const isBottomLeft = i === pos.length - 1 && j === 0;
        if (!isTopLeft && !isTopRight && !isBottomLeft) {
          placeAlignment(m, pos[i], pos[j]);
        }
      }
    }

    // Dark module
    setModule(m, 4 * spec.version + 9, 8, true, true);

    // Reserve format info cells
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        m.isFunc[8][i] = 1;
        m.isFunc[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      m.isFunc[8][s - 1 - i] = 1;
      m.isFunc[s - 1 - i][8] = 1;
    }
  }

  function formatBits(mask) {
    // EC level M = 00
    const data = (0b00 << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function placeFormatInfo(m, mask) {
    const bits = formatBits(mask);
    const s = m.size;
    // Bit 0 is LSB, placed near top-right & bottom-left
    const bitAt = (i) => ((bits >> i) & 1) === 1;

    for (let i = 0; i <= 5; i++) setModule(m, i, 8, bitAt(i), true);
    setModule(m, 7, 8, bitAt(6), true);
    setModule(m, 8, 8, bitAt(7), true);
    setModule(m, 8, 7, bitAt(8), true);
    for (let i = 9; i < 15; i++) setModule(m, 8, 14 - i, bitAt(i), true);

    for (let i = 0; i < 8; i++) setModule(m, 8, s - 1 - i, bitAt(i), true);
    for (let i = 8; i < 15; i++) setModule(m, s - 15 + i, 8, bitAt(i), true);
    setModule(m, 4 * ((s - 17) / 4) + 9, 8, true, true);
  }

  function placeData(m, codewords) {
    const s = m.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let col = s - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < s; i++) {
        const r = upward ? s - 1 - i : i;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (m.isFunc[r][c]) continue;
          let dark = false;
          if (bitIdx < totalBits) {
            const cw = codewords[bitIdx >> 3];
            dark = ((cw >> (7 - (bitIdx & 7))) & 1) === 1;
          }
          m.modules[r][c] = dark ? 1 : 0;
          bitIdx++;
        }
      }
      upward = !upward;
    }
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ];

  function penaltyScore(modules) {
    const s = modules.length;
    let score = 0;
    // Rule 1: runs >= 5
    for (let r = 0; r < s; r++) {
      let run = 1;
      for (let c = 1; c < s; c++) {
        if (modules[r][c] === modules[r][c - 1]) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < s; c++) {
      let run = 1;
      for (let r = 1; r < s; r++) {
        if (modules[r][c] === modules[r - 1][c]) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < s - 1; r++) {
      for (let c = 0; c < s - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    // Rule 4: dark ratio balance
    let dark = 0;
    for (let r = 0; r < s; r++) for (let c = 0; c < s; c++) if (modules[r][c]) dark++;
    const pct = (dark * 100) / (s * s);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encode(text) {
    const bytes = toUtf8Bytes(String(text || ''));
    const spec = pickVersion(bytes.length);
    const codewords = buildCodewords(bytes, spec);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMatrix = null;

    for (let mask = 0; mask < 8; mask++) {
      const m = makeMatrix(spec.size);
      placeFunctionPatterns(m, spec);
      placeData(m, codewords);
      const fn = MASKS[mask];
      for (let r = 0; r < m.size; r++) {
        for (let c = 0; c < m.size; c++) {
          if (!m.isFunc[r][c] && fn(r, c)) m.modules[r][c] ^= 1;
        }
      }
      placeFormatInfo(m, mask);
      const score = penaltyScore(m.modules);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestMatrix = m;
      }
    }

    return {
      version: spec.version,
      size: spec.size,
      mask: bestMask,
      modules: bestMatrix.modules
    };
  }

  function toSVG(text, opts = {}) {
    const size = opts.size || 140;
    const quiet = opts.quiet !== undefined ? opts.quiet : 2;
    const fg = opts.fg || '#111513';
    const bg = opts.bg || '#FFFFFF';
    const label = opts.label || text;
    const qr = encode(text);
    const dim = qr.size + quiet * 2;
    let path = '';
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          path += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR code for ${String(label).replace(/"/g, '&quot;')}"><rect width="${dim}" height="${dim}" fill="${bg}"/><path d="${path}" fill="${fg}"/></svg>`;
  }

  global.AssetQR = { encode, toSVG };
})(window);
