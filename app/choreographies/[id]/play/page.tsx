import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/choreography-input";
import { isDancerList } from "@/lib/dancers";
import { isPositions } from "@/lib/positions";
import { PlaybackView } from "./playback-view";

export default function Page({ params }: PageProps<"/choreographies/[id]/play">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-8">
      <Suspense fallback={<p>Laen…</p>}>
        <Playback params={params} />
      </Suspense>
    </main>
  );
}

// Awaits the request-time params inside Suspense, and reads cookies, so it is rendered per request and never cached.
async function Playback({ params }: Pick<PageProps<"/choreographies/[id]/play">, "params">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  // The Supabase client reads the clock while loading the session, which cannot happen during prerender.
  await connection();
  const supabase = await createClient();
  // RLS returns only the signed-in user's choreography, so another user's id is a 404.
  const { data: choreography, error } = await supabase
    .from("choreographies")
    .select("id, title, stage_width_m, stage_depth_m, dancers, scenes (name, sort_order, transition_seconds, positions)")
    .eq("id", id)
    .order("sort_order", { referencedTable: "scenes" })
    .maybeSingle();
  // A database failure goes to the error page instead of looking like a missing choreography.
  if (error) throw error;
  if (!choreography || !isDancerList(choreography.dancers) || choreography.scenes.length === 0) notFound();

  const scenes = choreography.scenes.map((s) => ({
    name: s.name,
    positions: s.positions,
    transitionSeconds: s.transition_seconds,
  }));
  const valid = scenes.flatMap((s) => (isPositions(s.positions) ? [{ ...s, positions: s.positions }] : []));
  if (valid.length !== scenes.length) notFound();

  return (
    <>
      <Link href={`/choreographies/${choreography.id}`} className="text-sm text-slate-600 hover:underline">← Muuda</Link>
      <h1 className="text-3xl font-semibold">{choreography.title}</h1>
      <PlaybackView
        widthM={choreography.stage_width_m}
        depthM={choreography.stage_depth_m}
        dancers={choreography.dancers}
        scenes={valid}
      />
    </>
  );
}
