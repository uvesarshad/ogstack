import { TFile } from "obsidian";
import type { Vault } from "obsidian";
import type { ChatAttachment, ChatMessage } from "../chat-store";
import type { LLMImage, LLMImageMediaType } from "../providers/provider-interface";
import { IMAGE_TOKEN_ESTIMATE } from "../providers/stream-core";

// Image attachments (pure helpers plus the vault reads/writes). The user's
// images are saved as vault files next to the chats and referenced from the
// chat file; every turn reads them back and sends them, base64, to providers
// that can see images. CLI providers never get them.
// AGENT SEE: docs/api/storage.md (attachments), docs/architecture/data-flow.md.
// AGENT NOTE: images are user-provided, not vault notes, so the note privacy
// gate does not apply; the cloud disclosure does (same as text). Replay reads
// only files under ATTACHMENTS_FOLDER, so a hand-edited chat file cannot make
// ogstack send some other vault file as an "image".

export { IMAGE_TOKEN_ESTIMATE };

export const ATTACHMENTS_FOLDER = "_agent/attachments";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES_PER_MESSAGE = 4;

export const IMAGE_MEDIA_TYPES: readonly LLMImageMediaType[] = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const EXT_BY_TYPE: Record<LLMImageMediaType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
const TYPE_BY_EXT: Record<string, LLMImageMediaType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};
const TYPE_LABEL: Record<LLMImageMediaType, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/gif": "GIF",
  "image/webp": "WebP",
};

/** Image types each provider accepts. CLI providers accept none. */
const ACCEPTED_TYPES: Record<string, readonly LLMImageMediaType[]> = {
  claude: IMAGE_MEDIA_TYPES,
  openai: IMAGE_MEDIA_TYPES,
  // Gemini reads PNG, JPEG and WebP (no GIF); x.ai and Ollama vision models take PNG and JPEG.
  gemini: ["image/png", "image/jpeg", "image/webp"],
  grok: ["image/png", "image/jpeg"],
  ollama: ["image/png", "image/jpeg"],
};

const PROVIDER_NAMES: Record<string, string> = {
  claude: "Claude",
  openai: "OpenAI",
  gemini: "Gemini",
  grok: "Grok",
  ollama: "Ollama",
  "claude-cli": "Claude Code (CLI)",
  "codex-cli": "Codex (CLI)",
  "gemini-cli": "Gemini CLI",
};

function providerName(provider: string): string {
  return PROVIDER_NAMES[provider] ?? provider;
}

/** True when `provider` can receive image attachments (the API providers; never a CLI). */
export function supportsImages(provider: string): boolean {
  return Object.prototype.hasOwnProperty.call(ACCEPTED_TYPES, provider);
}

export function isImageMediaType(t: unknown): t is LLMImageMediaType {
  return typeof t === "string" && (IMAGE_MEDIA_TYPES as readonly string[]).includes(t);
}

/** The plain message shown when a message has images and the provider can't receive them. */
export function unsupportedImagesMessage(provider: string): string {
  return `Image attachments work with the API providers; ${providerName(provider)} can't receive them.`;
}

/**
 * Why `provider` can't take these attachments, or null when it can. Checked
 * before any network call, so the turn fails fast with plain words.
 */
export function imageProblemFor(provider: string, attachments: ReadonlyArray<Pick<ChatAttachment, "mediaType">>): string | null {
  if (attachments.length === 0) return null;
  const accepted = ACCEPTED_TYPES[provider];
  if (!accepted) return unsupportedImagesMessage(provider);
  const bad = attachments.find((a) => !(accepted as readonly string[]).includes(a.mediaType));
  if (!bad) return null;
  const list = accepted.map((t) => TYPE_LABEL[t]);
  const allowed = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
  const badLabel = isImageMediaType(bad.mediaType) ? TYPE_LABEL[bad.mediaType] : bad.mediaType;
  return `${providerName(provider)} accepts ${allowed} images only, and this message has a ${badLabel}. Remove it, or switch to Claude or OpenAI.`;
}

/** Media type of a picked or pasted file: its MIME type, else its extension. Null when not a supported image. */
export function mediaTypeOf(file: { type?: string; name?: string }): LLMImageMediaType | null {
  if (isImageMediaType(file.type)) return file.type;
  if (file.type) return null;
  const ext = (file.name ?? "").split(".").pop()?.toLowerCase() ?? "";
  return TYPE_BY_EXT[ext] ?? null;
}

/**
 * Why `file` can't be attached, or null when it can. `count` is how many images
 * the message already has.
 */
export function checkImageFile(file: { type?: string; name?: string; size: number }, count: number): string | null {
  const name = file.name || "This file";
  if (count >= MAX_IMAGES_PER_MESSAGE) return `Up to ${MAX_IMAGES_PER_MESSAGE} images per message.`;
  if (!mediaTypeOf(file)) return `${name} isn't a PNG, JPEG, GIF or WebP image.`;
  if (file.size > MAX_IMAGE_BYTES) return `${name} is over 5 MB. Use a smaller image.`;
  return null;
}

// ── Bytes ↔ base64 ───────────────────────────────────────────────────

export function bytesToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const CHUNK = 0x8000;
  let bin = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(bin);
}

// ── Saving (send) ────────────────────────────────────────────────────

/** An image picked in the composer, not yet saved. */
export interface PendingImage {
  name: string;
  mediaType: LLMImageMediaType;
  bytes: ArrayBuffer;
}

function safeSegment(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "chat";
}

async function ensureFolder(vault: Vault, path: string): Promise<void> {
  let built = "";
  for (const part of path.split("/")) {
    built = built ? `${built}/${part}` : part;
    try {
      if (!(await vault.adapter.exists(built))) await vault.createFolder(built);
    } catch {
      /* created concurrently, or already there */
    }
  }
}

/**
 * Save the images of one message as vault files under
 * `_agent/attachments/<sessionId>/<time>-<n>.<ext>` (binary, through the vault
 * API) and return the references to store with the message. Throws when a file
 * can't be written; nothing is stored with the message then.
 */
export async function saveImageAttachments(
  vault: Vault,
  sessionId: string,
  images: PendingImage[],
  now: number = Date.now()
): Promise<ChatAttachment[]> {
  if (images.length === 0) return [];
  if (images.length > MAX_IMAGES_PER_MESSAGE) throw new Error(`Up to ${MAX_IMAGES_PER_MESSAGE} images per message.`);
  const folder = `${ATTACHMENTS_FOLDER}/${safeSegment(sessionId)}`;
  await ensureFolder(vault, folder);
  const out: ChatAttachment[] = [];
  let n = 0;
  for (const img of images) {
    if (!isImageMediaType(img.mediaType)) throw new Error(`${img.name || "This file"} isn't a PNG, JPEG, GIF or WebP image.`);
    if (img.bytes.byteLength > MAX_IMAGE_BYTES) throw new Error(`${img.name || "An image"} is over 5 MB.`);
    let path: string;
    do {
      n++;
      path = `${folder}/${now}-${n}.${EXT_BY_TYPE[img.mediaType]}`;
    } while (vault.getAbstractFileByPath(path) || (await vault.adapter.exists(path)));
    await vault.createBinary(path, img.bytes);
    out.push({ path, mediaType: img.mediaType, bytes: img.bytes.byteLength });
  }
  return out;
}

// ── Reading (replay) ─────────────────────────────────────────────────

/** True when `path` is a file ogstack itself saved as an attachment (no traversal, image extension). */
export function isAttachmentPath(path: string): boolean {
  if (!path.startsWith(`${ATTACHMENTS_FOLDER}/`)) return false;
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return false;
  if (path.includes("\\") || path.includes("\u0000")) return false;
  const ext = parts[parts.length - 1].split(".").pop()?.toLowerCase() ?? "";
  return Object.prototype.hasOwnProperty.call(TYPE_BY_EXT, ext);
}

async function readAttachment(vault: Vault, a: ChatAttachment): Promise<LLMImage | string> {
  const name = a.path.split("/").pop() ?? a.path;
  if (!isAttachmentPath(a.path) || !isImageMediaType(a.mediaType)) {
    return `An attached image (${name}) isn't in ogstack's attachments folder, so it was left out.`;
  }
  const file = vault.getAbstractFileByPath(a.path);
  let bytes: ArrayBuffer;
  try {
    if (file instanceof TFile) bytes = await vault.readBinary(file);
    else if (await vault.adapter.exists(a.path)) bytes = await vault.adapter.readBinary(a.path);
    else return `An attached image (${name}) is missing from the vault, so it was left out.`;
  } catch {
    return `An attached image (${name}) couldn't be read, so it was left out.`;
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) return `An attached image (${name}) is now over 5 MB, so it was left out.`;
  return { mediaType: a.mediaType, data: bytesToBase64(bytes) };
}

/**
 * Read back the images of `messages` (user turns only) as base64. Returns them
 * keyed by message object; problems (missing, unreadable, outside the
 * attachments folder) leave that image out and are reported through `warn`.
 */
export async function loadMessageImages(
  vault: Vault,
  messages: ChatMessage[],
  warn: (message: string) => void = () => undefined
): Promise<Map<ChatMessage, LLMImage[]>> {
  const out = new Map<ChatMessage, LLMImage[]>();
  for (const m of messages) {
    if (m.role !== "user" || !m.attachments || m.attachments.length === 0) continue;
    const images: LLMImage[] = [];
    for (const a of m.attachments.slice(0, MAX_IMAGES_PER_MESSAGE)) {
      const r = await readAttachment(vault, a);
      if (typeof r === "string") warn(r);
      else images.push(r);
    }
    if (images.length > 0) out.set(m, images);
  }
  return out;
}

/** Number of attachments across `messages`. */
export function attachmentCount(messages: ReadonlyArray<Pick<ChatMessage, "attachments">>): number {
  return messages.reduce((n, m) => n + (m.attachments?.length ?? 0), 0);
}

/** Copies of `messages` without attachments (for providers that can't receive images). */
export function withoutAttachments(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    if (!m.attachments) return m;
    const { attachments: _a, ...rest } = m;
    return rest;
  });
}
