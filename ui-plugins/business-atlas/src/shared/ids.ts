import type { Id } from "./types.ts";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * 生成带前缀的稳定 ID。不依赖 crypto.randomUUID，因为沙箱页面里它不一定可用。
 */
export function newId(prefix: string): Id {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const b of bytes) text += ALPHABET[b % 36];
  return prefix ? `${prefix}_${text}` : text;
}
