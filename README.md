# Fastest Bulk IBAN Validator

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/jehan771/fastest-bulk-iban-validator-1217/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/jehan771/fastest-bulk-iban-validator-1217/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Entry for the make.fun bounty
[Fastest Bulk IBAN Checksum Validator](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9):
validate ~100k IBANs per test as fast as possible.

## How it works

`main.ts` (Node 22, standard library only) makes a single pass over the raw
input bytes:

- A precomputed transition table `NEXT[byte][remainder]` gives the new
  mod-97 remainder for every byte in one lookup (255 marks a byte that can
  never appear in an IBAN). A letter expands to two decimal digits, and
  since 100 ≡ 3 (mod 97) its multiplier is 3; a digit's is 10. Lowercase
  rows are folded into the same table, so there is no per-character
  normalisation.
- Spaces are skipped; the first four characters (country code + check
  digits) are held back and appended after the BBAN as one affine step —
  appending them multiplies the remainder by 100·100·10·10 ≡ 27 (mod 97).
- Output is written straight into a preallocated `Buffer` using prebuilt
  `" VALID\n"` / `" INVALID\n"` suffixes.
- A line that is already known invalid (bad country code, non-digit check
  digits, illegal character, overlong) is abandoned with a native memchr
  (`Buffer.indexOf`) to the next LF instead of scanning the rest byte by
  byte.

## Run

```sh
node main.ts
```

Reads the single `.in` file in `/input` and writes `/output/<id>.out`, one
`CC VALID` / `CC INVALID` line per input line (`XX INVALID` when the first
two non-space characters are not both letters). For local testing, optional
arguments override the directories: `node main.ts <input-dir> <output-dir>`.

## License

MIT
