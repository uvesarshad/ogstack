// Hashing helpers for skill installs. They use the platform Web Crypto API
// (crypto.subtle), which Obsidian (Electron and mobile) and Node both provide, so no
// package is needed. Mirrors the logic in scripts/lib/gstack.mjs.

function toHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function subtle(): SubtleCrypto {
  const s = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (!s) throw new Error("Web Crypto is not available in this environment");
  return s;
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? utf8Bytes(data) : data;
  return toHex(await subtle().digest("SHA-256", bytes as BufferSource));
}

// Git's blob object id: sha1("blob <byteLength>\0" + bytes). The GitHub trees API
// reports this for every file, so comparing it to what was downloaded proves the
// bytes match the pinned commit regardless of the transport.
export async function gitBlobSha(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? utf8Bytes(data) : data;
  const header = utf8Bytes(`blob ${bytes.length}\0`);
  const all = new Uint8Array(header.length + bytes.length);
  all.set(header, 0);
  all.set(bytes, header.length);
  return toHex(await subtle().digest("SHA-1", all as BufferSource));
}

// A full 40-character lowercase hex commit SHA. Branch names and short SHAs are refused:
// a moving ref cannot be pinned or verified.
export function isFullSha(s: unknown): s is string {
  return typeof s === "string" && /^[0-9a-f]{40}$/.test(s);
}
