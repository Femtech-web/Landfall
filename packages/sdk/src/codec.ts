import type { Intent } from "@landfall/protocol";

/**
 * Lossless JSON for values that contain bigints. Intents carry wei amounts above 2^53, so plain `JSON.stringify`
 * would throw and `JSON.parse` would round them; bigints are written as `{"$bigint":"<decimal>"}`.
 */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? { $bigint: v.toString() } : v));
}

export function fromJson<T>(text: string): T {
  return JSON.parse(text, (_key, v) =>
    v !== null && typeof v === "object" && typeof v.$bigint === "string" && Object.keys(v).length === 1
      ? BigInt(v.$bigint)
      : v,
  ) as T;
}

export function cloneIntent(intent: Intent): Intent {
  return fromJson<Intent>(toJson(intent));
}
