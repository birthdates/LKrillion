import { TierId } from "./constants";

export interface PackedRound {
  i: number;
  p: string;
  a: string;
  m: string | null;
  t: TierId;
  s: number;
}

export interface PackedRevealItem {
  roundIndex: number;
  krillionGems: { canonical: string; score: number }[];
  deepCuts: { canonical: string; score: number }[];
  rare: { canonical: string; score: number }[];
  schooler: { canonical: string; score: number }[];
  plankton: { canonical: string; score: number }[];
}

export interface PackedResultPayload {
  v: 1;
  mode: "daily" | "unlimited";
  titleLabel: string;
  displayName?: string | null;
  diveDate?: string | null;
  totalScore: number;
  rounds: PackedRound[];
  revealed?: PackedRevealItem[];
  playerId?: string | null;
}

const SECRET_PEPPER = "LK_TRENCH_9472_SALT";

function fnv1a32(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function nextKeyByte(state: { s: number }, idx: number): number {
  const pepperCode = SECRET_PEPPER.charCodeAt(idx % SECRET_PEPPER.length);
  state.s = (Math.imul(state.s, 1664525) + 1013904223) >>> 0;
  return ((state.s >>> 16) ^ pepperCode ^ (idx * 31)) & 0xff;
}

function toBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(b64 + pad, "base64"));
    }
    const bin = atob(b64 + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function encodeResultToken(payload: PackedResultPayload): string {
  const json = JSON.stringify(payload);
  const raw = new TextEncoder().encode(json);
  const checksum = fnv1a32(raw);

  // Random 2-byte salt so identical payloads produce distinct tokens
  const salt = Math.floor(Math.random() * 0xffff);
  const out = new Uint8Array(6 + raw.length);
  out[0] = (salt >>> 8) & 0xff;
  out[1] = salt & 0xff;

  const plain = new Uint8Array(4 + raw.length);
  plain[0] = (checksum >>> 24) & 0xff;
  plain[1] = (checksum >>> 16) & 0xff;
  plain[2] = (checksum >>> 8) & 0xff;
  plain[3] = checksum & 0xff;
  plain.set(raw, 4);

  const state = { s: (salt ^ 0x5a3c9e17) >>> 0 };
  for (let i = 0; i < plain.length; i++) {
    const kb = nextKeyByte(state, i);
    const mixed = ((plain[i] ^ kb) + (i & 0x0f)) & 0xff;
    out[2 + i] = mixed;
  }

  return toBase64Url(out);
}

export function decodeResultToken(token: string): PackedResultPayload | null {
  const bytes = fromBase64Url(token);
  if (!bytes || bytes.length < 8) return null;

  const salt = ((bytes[0] << 8) | bytes[1]) >>> 0;
  const plain = new Uint8Array(bytes.length - 2);
  const state = { s: (salt ^ 0x5a3c9e17) >>> 0 };

  for (let i = 0; i < plain.length; i++) {
    const kb = nextKeyByte(state, i);
    const unmixed = (bytes[2 + i] - (i & 0x0f) + 256) & 0xff;
    plain[i] = (unmixed ^ kb) & 0xff;
  }

  const expectedChecksum =
    ((plain[0] << 24) | (plain[1] << 16) | (plain[2] << 8) | plain[3]) >>> 0;
  const raw = plain.slice(4);
  if (fnv1a32(raw) !== expectedChecksum) {
    return null;
  }

  try {
    const json = new TextDecoder().decode(raw);
    const parsed = JSON.parse(json) as PackedResultPayload;
    if (parsed.v !== 1 || !Array.isArray(parsed.rounds)) return null;
    return parsed;
  } catch {
    return null;
  }
}
