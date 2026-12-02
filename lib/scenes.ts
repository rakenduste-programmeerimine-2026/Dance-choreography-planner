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

export const MIN_TRANSITION_SECONDS = 0.5;
export const MAX_TRANSITION_SECONDS = 60;

// Server type guard; the database CHECK constraint on transition_seconds is the second line of defence.
export function isTransitionSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= MIN_TRANSITION_SECONDS && value <= MAX_TRANSITION_SECONDS;
}

// Parses the text of the number input; returns the Estonian error or the value to save.
export function parseTransitionSeconds(text: string): { value: number } | { error: string } {
  const value = text.trim() === "" ? NaN : Number(text);
  return isTransitionSeconds(value)
    ? { value }
    : { error: `Kestus peab olema ${MIN_TRANSITION_SECONDS}–${MAX_TRANSITION_SECONDS} sekundit` };
}
