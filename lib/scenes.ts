// Pure so Vitest can test it; the database CHECK constraint on the name is the second line of defence.
import { isUuid } from "./choreography-input";

// Estonian error for a scene name, or null when the trimmed name can be saved.
export function sceneNameError(name: string): string | null {
  const length = name.trim().length;
  return length >= 1 && length <= 60 ? null : "Nimi peab olema 1–60 tähemärki";
}

export function isUuidList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isUuid) && new Set(value).size === value.length;
}
