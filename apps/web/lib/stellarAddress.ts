// Minimal StrKey validation for Soroban contract addresses, without pulling in the
// full stellar-sdk dependency. Contract addresses are base32-encoded, start with
// "C", and are always 56 characters long (3 version bits + 32 bytes payload + 16 bit
// checksum, base32 encoded).
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(input: string): Uint8Array | null {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function crc16xmodem(data: Uint8Array): number {
  let crc = 0x0000;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc;
}

/**
 * Returns true when `value` is a syntactically valid Soroban contract address
 * (StrKey "C..." form), including the version byte and checksum.
 */
export function isValidContractAddress(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length !== 56 || !trimmed.startsWith("C")) return false;
  if (!/^[A-Z2-7]+$/.test(trimmed)) return false;

  const decoded = base32Decode(trimmed);
  if (!decoded || decoded.length !== 35) return false;

  const versionByte = decoded[0];
  if (versionByte !== 0x10) return false; // ed25519-based "contract" version byte

  const payload = decoded.slice(0, 33);
  const checksum = decoded.slice(33, 35);
  const expected = crc16xmodem(payload);
  const expectedBytes = new Uint8Array([expected & 0xff, (expected >> 8) & 0xff]);
  return checksum[0] === expectedBytes[0] && checksum[1] === expectedBytes[1];
}
