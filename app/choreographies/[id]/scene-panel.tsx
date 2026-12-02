"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { parseTransitionSeconds, sceneNameError } from "@/lib/scenes";
import { addScene, deleteScene, renameScene, reorderScenes, setTransitionDuration, type SaveResult } from "./actions";
import { SaveStatus, type SaveState } from "./save-status";

type Scene = { id: string; name: string; transitionSeconds: number };
type Props = { choreographyId: string; scenes: Scene[]; selectedId: string };

export function ScenePanel({ choreographyId, scenes, selectedId }: Props) {
  // Shows an edit at once; falls back to the server's list when the save ends, so a failed save shows what is stored.
  const [shown, setShown] = useOptimistic(scenes);
  const [, startTransition] = useTransition();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const lastFailed = useRef<(() => void) | null>(null);
  const router = useRouter();

  // Edits are blocked while a save runs or has failed, so "Proovi uuesti" always resends the failed change.
  const locked = state !== "saved";

  function save(next: Scene[] | null, send: () => Promise<SaveResult>, onSaved?: () => void) {
    // Set outside the transition, which would otherwise hold it back until the save ends.
    setState("saving");
    setError(null);
    startTransition(async () => {
      if (next) setShown(next);
      // A network failure or a redirected request throws; without this it would reach the error boundary.
      const result = await send().catch((): SaveResult => ({ ok: false, error: "Salvestamine ebaõnnestus" }));
      if (result.ok) {
        lastFailed.current = null;
        setState("saved");
        onSaved?.();
      } else {
        lastFailed.current = () => save(next, send, onSaved);
        setState("failed");
        setError(result.error);
      }
    });
  }

  function move(index: number, by: -1 | 1) {
    const next = [...shown];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    save(next, () => reorderScenes(choreographyId, next.map((s) => s.id)));
  }

  const rename = (scene: Scene, name: string) =>
    save(shown.map((s) => (s.id === scene.id ? { ...s, name } : s)), () => renameScene(scene.id, name));

  const setDuration = (scene: Scene, seconds: number) =>
    save(shown.map((s) => (s.id === scene.id ? { ...s, transitionSeconds: seconds } : s)), () => setTransitionDuration(scene.id, seconds));

  function remove(scene: Scene) {
    if (!confirm(`Kustutan stseeni ${scene.name}?`)) return;
    save(shown.filter((s) => s.id !== scene.id), () => deleteScene(scene.id));
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="scenes-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="scenes-heading" className="text-xl font-medium">Stseenid</h2>
        <SaveStatus state={state} error={error} onRetry={() => lastFailed.current?.()} />
      </div>
      <ol className="flex flex-col gap-2">
        {shown.map((s, i) => (
          <SceneRow
            key={s.id}
            scene={s}
            selected={s.id === selectedId}
            disabled={locked}
            first={i === 0}
            last={i === shown.length - 1}
            only={shown.length === 1}
            onRename={rename}
            onDuration={setDuration}
            onMove={(by) => move(i, by)}
            onDelete={remove}
          />
        ))}
      </ol>
      <button
        type="button"
        disabled={locked}
        onClick={() => {
          // The id is chosen here so a retry after a lost response cannot add the scene twice.
          const id = crypto.randomUUID();
          save(null, () => addScene(choreographyId, id), () => router.replace(`?scene=${id}`));
        }}
        className="self-start rounded-full border border-slate-300 px-4 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-50"
      >
        Lisa stseen
      </button>
    </section>
  );
}

type RowProps = {
  scene: Scene;
  selected: boolean;
  disabled: boolean;
  first: boolean;
  last: boolean;
  only: boolean;
  onRename: (scene: Scene, name: string) => void;
  onDuration: (scene: Scene, seconds: number) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: (scene: Scene) => void;
};

function SceneRow({ scene, selected, disabled, first, last, only, onRename, onDuration, onMove, onDelete }: RowProps) {
  const [draft, setDraft] = useState(scene.name);
  const [nameMessage, setNameMessage] = useState<string | null>(null);
  // Follow the shown name, so a failed save puts the stored name back in the input.
  const [shownName, setShownName] = useState(scene.name);
  if (scene.name !== shownName) {
    setShownName(scene.name);
    setDraft(scene.name);
  }

  function confirmName() {
    const name = draft.trim();
    if (name === scene.name) return setNameMessage(null);
    const message = sceneNameError(name);
    setNameMessage(message);
    if (!message) onRename(scene, name);
  }

  const [durationDraft, setDurationDraft] = useState(String(scene.transitionSeconds));
  const [durationMessage, setDurationMessage] = useState<string | null>(null);
  // Follow the shown value, so a failed save puts the stored duration back in the input.
  const [shownDuration, setShownDuration] = useState(scene.transitionSeconds);
  if (scene.transitionSeconds !== shownDuration) {
    setShownDuration(scene.transitionSeconds);
    setDurationDraft(String(scene.transitionSeconds));
  }

  function confirmDuration() {
    const parsed = parseTransitionSeconds(durationDraft);
    setDurationMessage("error" in parsed ? parsed.error : null);
    if ("error" in parsed || parsed.value === scene.transitionSeconds) return;
    onDuration(scene, parsed.value);
  }

  const button = "rounded-full border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 disabled:opacity-50";

  return (
    <li className={`flex flex-wrap items-center gap-3 rounded-lg border p-2 ${selected ? "border-slate-900" : "border-slate-200"}`}>
      <Link
        href={`?scene=${scene.id}`}
        aria-current={selected ? "page" : undefined}
        className={`rounded-full px-3 py-1 text-sm ${selected ? "bg-slate-900 text-white" : "border border-slate-300 hover:bg-slate-100"}`}
      >
        {selected ? "Valitud" : "Vali"}
      </Link>
      <label className="flex items-center gap-2 text-sm">
        Nimi
        <input
          value={draft}
          disabled={disabled}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={confirmName}
          onKeyDown={(e) => e.key === "Enter" && confirmName()}
          aria-invalid={nameMessage !== null}
          className="w-56 rounded border border-slate-300 px-2 py-1"
        />
      </label>
      {!first && (
        <label className="flex items-center gap-2 text-sm">
          Üleminek (s)
          <input
            type="number"
            min={0.5}
            max={60}
            step={0.5}
            value={durationDraft}
            disabled={disabled}
            onChange={(e) => setDurationDraft(e.target.value)}
            onBlur={confirmDuration}
            onKeyDown={(e) => e.key === "Enter" && confirmDuration()}
            aria-invalid={durationMessage !== null}
            className="w-20 rounded border border-slate-300 px-2 py-1"
          />
        </label>
      )}
      <button type="button" onClick={() => onMove(-1)} disabled={disabled || first} className={button}>
        Üles
      </button>
      <button type="button" onClick={() => onMove(1)} disabled={disabled || last} className={button}>
        Alla
      </button>
      <button
        type="button"
        onClick={() => onDelete(scene)}
        disabled={disabled || only}
        className="rounded-full border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        Kustuta
      </button>
      {nameMessage && <p role="alert" className="w-full text-sm text-red-700">{nameMessage}</p>}
      {durationMessage && <p role="alert" className="w-full text-sm text-red-700">{durationMessage}</p>}
    </li>
  );
}
