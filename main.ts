// Fastest bulk IBAN checksum validator.
// One run = one test: read the single .in file in /input, write /output/<id>.out.
// Optional argv[2]/argv[3] override the input/output directories for local
// testing; with no arguments the graded /input -> /output behaviour is used.
//
// Method: one pass over the raw bytes with a precomputed transition table
// NEXT[byte][remainder] -> new remainder (255 for a byte that can never
// appear in an IBAN). A letter expands to two decimal digits, and since
// 100 = 3 (mod 97) its multiplier is 3; a digit's is 10. Spaces are skipped
// and lowercase is folded by the table, so no per-character normalisation is
// needed. The first four characters are held back and appended after the
// BBAN as one affine step (appending CC + check digits multiplies the
// remainder by 100*100*10*10 = 27 mod 97). Output goes straight into a
// preallocated Buffer, and a line that is already known invalid is abandoned
// with a native memchr (Buffer.indexOf) to the next LF instead of scanning
// the rest byte by byte.
const { readFileSync, writeFileSync, readdirSync, mkdirSync } = require('node:fs');

const inDir: string = process.argv[2] || '/input';
const outDir: string = process.argv[3] || '/output';

let name = '';
for (const f of readdirSync(inDir)) {
  if (f.endsWith('.in')) { name = f; break; }
}
const buf: Buffer = readFileSync(inDir + '/' + name);
const n = buf.length;

const SUF_OK = Buffer.from([32, 86, 65, 76, 73, 68, 10]); // " VALID\n"
const SUF_BAD = Buffer.from([32, 73, 78, 86, 65, 76, 73, 68, 10]); // " INVALID\n"

// NEXT[(byte << 7) + rem] = (rem * mul + value) % 97 for alphanumeric bytes,
// 255 otherwise. Built incrementally: stepping rem by 1 adds mul (mod 97),
// so construction needs no division.
const NEXT = new Uint8Array(32768).fill(255);
for (let c = 48; c <= 57; c++) {
  let a = c - 48;
  const base = c << 7;
  for (let r = 0; r < 97; r++) { NEXT[base + r] = a; a += 10; if (a >= 97) a -= 97; }
}
for (let c = 65; c <= 90; c++) {
  let a = c - 55;
  const base = c << 7;
  for (let r = 0; r < 97; r++) { NEXT[base + r] = a; a += 3; if (a >= 97) a -= 97; }
}
for (let c = 97; c <= 122; c++) {
  let a = c - 87;
  const base = c << 7;
  for (let r = 0; r < 97; r++) { NEXT[base + r] = a; a += 3; if (a >= 97) a -= 97; }
}

let out = Buffer.allocUnsafe(n + 16);
let cap = out.length;
let o = 0;
let i = 0;
line: while (i < n) {
  if (o + 11 > cap) {
    const bigger = Buffer.allocUnsafe(cap * 2 + 64);
    out.copy(bigger, 0, 0, o);
    out = bigger;
    cap = out.length;
  }
  let c1 = 0;
  let c2 = 0;
  let head2 = 0;
  let head3 = 0;
  let c = 32;
  // Fast path: most lines start directly with LLDD and no spaces.
  if (i + 4 <= n) {
    const a = buf[i];
    const b = buf[i + 1];
    const d = buf[i + 2];
    const e = buf[i + 3];
    if ((a | 32) >= 97 && (a | 32) <= 122 && (b | 32) >= 97 && (b | 32) <= 122 &&
        d >= 48 && d <= 57 && e >= 48 && e <= 57) {
      c1 = a & 223; c2 = b & 223; head2 = d; head3 = e;
      i += 4;
      c = -1; // head parsed; fall through to the BBAN loop
    }
  }
  if (c !== -1) {
    // First non-space character must be a letter.
    while (i < n && (c = buf[i]) === 32) i++;
    if (i >= n || c === 10) { // empty / spaces-only line
      if (i < n) i++;
      out[o++] = 88; out[o++] = 88; out.set(SUF_BAD, o); o += 9;
      continue line;
    }
    i++;
    c1 = c & 223;
    if ((c | 32) < 97 || (c | 32) > 122) {
      out[o++] = 88; out[o++] = 88; out.set(SUF_BAD, o); o += 9;
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
      continue line;
    }
    // Second non-space character must be a letter.
    c = 32;
    while (i < n && (c = buf[i]) === 32) i++;
    if (i >= n || c === 10) { // only one character on the line
      if (i < n) i++;
      out[o++] = 88; out[o++] = 88; out.set(SUF_BAD, o); o += 9;
      continue line;
    }
    i++;
    c2 = c & 223;
    if ((c | 32) < 97 || (c | 32) > 122) {
      out[o++] = 88; out[o++] = 88; out.set(SUF_BAD, o); o += 9;
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
      continue line;
    }
    // Check digits: characters three and four must both be digits.
    for (let k = 0; k < 2; k++) {
      c = 32;
      while (i < n && (c = buf[i]) === 32) i++;
      if (i >= n || c === 10) { // line too short
        if (i < n) i++;
        out[o++] = c1; out[o++] = c2; out.set(SUF_BAD, o); o += 9;
        continue line;
      }
      i++;
      if (c < 48 || c > 57) {
        out[o++] = c1; out[o++] = c2; out.set(SUF_BAD, o); o += 9;
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
        continue line;
      }
      if (k === 0) head2 = c; else head3 = c;
    }
  }
  // BBAN: everything from character five to end of line. The length cap is
  // only enforced every 32 characters (plus the final 15..34 check), which
  // still abandons very long lines early via the memchr skip below.
  let len = 4;
  let rem = 0;
  let bad = false;
  while (i < n) {
    c = buf[i++];
    if (c === 10) break;
    if (c === 32) continue;
    if ((++len & 31) === 0 && len > 34) { bad = true; break; }
    rem = NEXT[(c << 7) + rem];
    if (rem > 96) { bad = true; break; }
  }
  if (bad) {
    const j = buf.indexOf(10, i);
    i = j < 0 ? n : j + 1;
    out[o++] = c1; out[o++] = c2; out.set(SUF_BAD, o); o += 9;
    continue line;
  }
  if (len >= 15 && len <= 34) {
    rem = (rem * 27 + (((c1 - 55) * 3 + (c2 - 55)) * 10 + (head2 - 48)) * 10 + (head3 - 48)) % 97;
    if (rem === 1) {
      out[o++] = c1; out[o++] = c2; out.set(SUF_OK, o); o += 7;
      continue line;
    }
  }
  out[o++] = c1; out[o++] = c2; out.set(SUF_BAD, o); o += 9;
}

const outPath = outDir + '/' + name.slice(0, -3) + '.out';
try {
  writeFileSync(outPath, out.subarray(0, o));
} catch (e: any) {
  if (e && e.code === 'ENOENT') {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(outPath, out.subarray(0, o));
  } else {
    throw e;
  }
}
