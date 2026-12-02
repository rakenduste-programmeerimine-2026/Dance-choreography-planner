import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/choreography-input";
import { isDancerList } from "@/lib/dancers";
import { isPositions } from "@/lib/positions";
import { DancerPanel } from "./dancer-panel";
import { ScenePanel } from "./scene-panel";
import { StageEditor } from "./stage-editor";

export default function Page({ params, searchParams }: PageProps<"/choreographies/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-8">
      <Link href="/" className="text-sm text-slate-600 hover:underline">← Minu koreograafiad</Link>
      <Suspense fallback={<p>Laen…</p>}>
        <Editor params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Awaits the request-time params inside Suspense, and reads cookies, so it is rendered per request and never cached.
async function Editor({ params, searchParams }: PageProps<"/choreographies/[id]">) {
  const { id } = await params;
  const { scene: sceneParam } = await searchParams;
  if (!isUuid(id)) notFound();

  // The Supabase client reads the clock while loading the session, which cannot happen during prerender.
  await connection();
  const supabase = await createClient();
  // RLS returns only the signed-in user's choreography, so another user's id is a 404.
  const { data: choreography, error } = await supabase
    .from("choreographies")
    .select("id, title, stage_width_m, stage_depth_m, dancers, scenes (id, name, sort_order, transition_seconds, positions)")
    .eq("id", id)
    .order("sort_order", { referencedTable: "scenes" })
    .maybeSingle();
  // A database failure goes to the error page instead of looking like a missing choreography.
  if (error) throw error;
  if (!choreography || !isDancerList(choreography.dancers)) notFound();

  // The shown scene is the `scene` search param; a missing or unknown id falls back to the first scene.
  const scenes = choreography.scenes;
  const scene = scenes.find((s) => s.id === sceneParam) ?? scenes[0];
  if (!isPositions(scene.positions)) notFound();
  // Paths run from the previous scene; the first scene has none.
  const sceneIndex = scenes.indexOf(scene);
  const previous = sceneIndex > 0 ? scenes[sceneIndex - 1].positions : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">{choreography.title}</h1>
        <Link
          href={`/choreographies/${choreography.id}/play`}
          className="rounded-full border border-slate-900 bg-slate-900 px-5 py-1.5 font-medium text-white hover:bg-slate-700"
        >
          Esita
        </Link>
      </div>
      <ScenePanel choreographyId={choreography.id} scenes={scenes.map(({ id, name, transition_seconds }) => ({ id, name, transitionSeconds: transition_seconds }))} selectedId={scene.id} />
      <StageEditor
        key={scene.id}
        sceneId={scene.id}
        widthM={choreography.stage_width_m}
        depthM={choreography.stage_depth_m}
        dancers={choreography.dancers}
        positions={scene.positions}
        previousPositions={isPositions(previous) ? previous : null}
      />
      <DancerPanel choreographyId={choreography.id} sceneId={scene.id} dancers={choreography.dancers} />
    </>
  );
}
