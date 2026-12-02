"use server";

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/choreography-input";
import { firstFreeSlot, isDancer, isDancerList, labelError, MAX_DANCERS, nextLabel, type Dancer } from "@/lib/dancers";
import { clearWaypoints, isPositions, isWaypointList, movePosition, setWaypoints } from "@/lib/positions";
import { isTransitionSeconds, isUuidList, sceneNameError } from "@/lib/scenes";

export type SaveResult = { ok: true } | { ok: false; error: string };

const FAILED: SaveResult = { ok: false, error: "Salvestamine ebaõnnestus" };

// Server Actions are reachable by direct POST, so each one checks the session and its input itself.
async function signedInClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims ? supabase : null;
}

// RLS returns only the caller's choreography, so another user's id reads as not found.
async function loadDancers(supabase: Awaited<ReturnType<typeof createClient>>, choreographyId: string) {
  const { data } = await supabase.from("choreographies").select("dancers").eq("id", choreographyId).maybeSingle();
  return data && isDancerList(data.dancers) ? data.dancers : null;
}

function isPoint(value: unknown): value is { x: number; y: number } {
  return typeof value === "object" && value !== null && "x" in value && "y" in value &&
    typeof value.x === "number" && typeof value.y === "number";
}

function positionPoints(positions: unknown): { x: number; y: number }[] {
  if (typeof positions !== "object" || positions === null) return [];
  const values: unknown[] = Object.values(positions);
  return values.filter(isPoint);
}

export async function addDancer(choreographyId: unknown, sceneId: unknown, dancerId: unknown): Promise<SaveResult> {
  if (!isUuid(choreographyId) || !isUuid(sceneId) || !isUuid(dancerId)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  const dancers = await loadDancers(supabase, choreographyId);
  if (!dancers) return FAILED;
  // A retry of an add whose response was lost: the dancer is already there.
  if (dancers.some((d) => d.id === dancerId)) return { ok: true };
  if (dancers.length >= MAX_DANCERS) return { ok: false, error: `Tantsijaid saab olla kuni ${MAX_DANCERS}` };

  // The free slot is taken from the shown scene and then used in every scene.
  const { data: scene } = await supabase
    .from("scenes")
    .select("positions")
    .eq("id", sceneId)
    .eq("choreography_id", choreographyId)
    .maybeSingle();
  if (!scene) return FAILED;

  const dancer: Dancer = { id: dancerId, label: nextLabel(dancers), gender: "naine" };
  const slot = firstFreeSlot(positionPoints(scene.positions));
  const { error } = await supabase.rpc("add_dancer", {
    p_choreography_id: choreographyId,
    p_dancer: dancer,
    p_x: slot.x,
    p_y: slot.y,
  });
  if (error) return FAILED;
  refresh();
  return { ok: true };
}

export async function updateDancer(choreographyId: unknown, input: unknown): Promise<SaveResult> {
  if (!isUuid(choreographyId) || !isDancer(input)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  const dancers = await loadDancers(supabase, choreographyId);
  if (!dancers || !dancers.some((d) => d.id === input.id)) return FAILED;
  const error = labelError(input.label, input.id, dancers);
  if (error) return { ok: false, error };

  const next = dancers.map((d) => (d.id === input.id ? input : d));
  const { data, error: dbError } = await supabase
    .from("choreographies")
    .update({ dancers: next })
    .eq("id", choreographyId)
    .select("id");
  if (dbError || data.length === 0) return FAILED;
  refresh();
  return { ok: true };
}

export async function deleteDancer(choreographyId: unknown, dancerId: unknown): Promise<SaveResult> {
  if (!isUuid(choreographyId) || !isUuid(dancerId)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  const { error } = await supabase.rpc("delete_dancer", {
    p_choreography_id: choreographyId,
    p_dancer_id: dancerId,
  });
  if (error) return FAILED;
  refresh();
  return { ok: true };
}

// Sends one dancer's new spot, not the whole scene, so a stale client can never overwrite waypoints
// or dancers that changed elsewhere.
export async function moveDancer(sceneId: unknown, dancerId: unknown, x: unknown, y: unknown): Promise<SaveResult> {
  if (!isUuid(sceneId) || !isUuid(dancerId) || typeof x !== "number" || typeof y !== "number") return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  // RLS returns only scenes of the caller's choreographies.
  const { data: scene } = await supabase.from("scenes").select("positions").eq("id", sceneId).maybeSingle();
  if (!scene || !isPositions(scene.positions)) return FAILED;
  const next = movePosition(scene.positions, dancerId, { x, y });
  if (!next) return FAILED;

  const { data, error } = await supabase.from("scenes").update({ positions: next }).eq("id", sceneId).select("id");
  if (error || data.length === 0) return FAILED;
  refresh();
  return { ok: true };
}

export async function addScene(choreographyId: unknown, sceneId: unknown): Promise<SaveResult> {
  if (!isUuid(choreographyId) || !isUuid(sceneId)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  // RLS returns only scenes of the caller's choreographies.
  const { data: scenes } = await supabase
    .from("scenes")
    .select("id, sort_order, positions")
    .eq("choreography_id", choreographyId)
    .order("sort_order");
  if (!scenes || scenes.length === 0) return FAILED;
  // A retry of an add whose response was lost: the scene is already there.
  if (scenes.some((s) => s.id === sceneId)) return { ok: true };
  const last = scenes[scenes.length - 1];
  if (!isPositions(last.positions)) return FAILED;

  const { error } = await supabase.from("scenes").insert({
    id: sceneId,
    choreography_id: choreographyId,
    sort_order: last.sort_order + 1,
    name: `Stseen ${scenes.length + 1}`,
    positions: clearWaypoints(last.positions),
  });
  if (error) return FAILED;
  refresh();
  return { ok: true };
}

export async function renameScene(sceneId: unknown, name: unknown): Promise<SaveResult> {
  if (!isUuid(sceneId) || typeof name !== "string") return FAILED;
  const error = sceneNameError(name);
  if (error) return { ok: false, error };
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  const { data, error: dbError } = await supabase
    .from("scenes")
    .update({ name: name.trim() })
    .eq("id", sceneId)
    .select("id");
  if (dbError || data.length === 0) return FAILED;
  refresh();
  return { ok: true };
}

// sceneIds is the full new order; the database function checks it matches the choreography's scenes.
export async function reorderScenes(choreographyId: unknown, sceneIds: unknown): Promise<SaveResult> {
  if (!isUuid(choreographyId) || !isUuidList(sceneIds)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  const { error } = await supabase.rpc("reorder_scenes", {
    p_choreography_id: choreographyId,
    p_scene_ids: sceneIds,
  });
  if (error) return FAILED;
  refresh();
  return { ok: true };
}

export async function deleteScene(sceneId: unknown): Promise<SaveResult> {
  if (!isUuid(sceneId)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  const { error } = await supabase.rpc("delete_scene", { p_scene_id: sceneId });
  if (error) return FAILED;
  refresh();
  return { ok: true };
}

// Replaces one dancer's whole waypoint list in one scene, so a stale client cannot overwrite other dancers' paths.
export async function saveWaypoints(sceneId: unknown, dancerId: unknown, waypoints: unknown): Promise<SaveResult> {
  if (!isUuid(sceneId) || !isUuid(dancerId) || !isWaypointList(waypoints)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  // RLS returns only scenes of the caller's choreographies.
  const { data: scene } = await supabase.from("scenes").select("sort_order, positions").eq("id", sceneId).maybeSingle();
  // The first scene has no previous scene, so it has no paths.
  if (!scene || scene.sort_order === 0 || !isPositions(scene.positions)) return FAILED;
  const next = setWaypoints(scene.positions, dancerId, waypoints);
  if (!next) return FAILED;

  const { data, error } = await supabase.from("scenes").update({ positions: next }).eq("id", sceneId).select("id");
  if (error || data.length === 0) return FAILED;
  refresh();
  return { ok: true };
}

export async function setTransitionDuration(sceneId: unknown, seconds: unknown): Promise<SaveResult> {
  if (!isUuid(sceneId) || !isTransitionSeconds(seconds)) return FAILED;
  const supabase = await signedInClient();
  if (!supabase) return { ok: false, error: "Palun logi sisse" };

  // The first scene has no transition, so its duration is never set.
  const { data, error } = await supabase
    .from("scenes")
    .update({ transition_seconds: seconds })
    .eq("id", sceneId)
    .gt("sort_order", 0)
    .select("id");
  if (error || data.length === 0) return FAILED;
  refresh();
  return { ok: true };
}
