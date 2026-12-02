# Tantsukava (Dance-choreography-planner)

A web app for planning a dance as a sequence of scenes: where each dancer stands, the path they take to the next scene, and the whole choreography played back as one continuous animation.

## Problem

Choreographers, dance coaches and dance teachers plan formations on paper or with tools that show static positions. Static drawings and ArrangeUs show where dancers stand in each scene, but not how they move between scenes. Transitions are where collisions and timing problems appear, so they are the hardest part to plan and explain to dancers.

## Scope

Three features:

1. Create, rename and delete choreographies. Add, rename, set gender for and delete dancers. Add, rename, reorder and delete scenes, and drag dancers to their places on the stage in each scene.
2. For each scene after the first, show every dancer's path from the previous scene, add, drag and remove waypoints, and set the transition duration.
3. Play the whole choreography as an animation: scenes follow one another and dots move along their paths.

Users sign in with Google and see only their own choreographies. The UI is in Estonian and targets desktop and tablet.

Not in scope: sharing a choreography, video export, music sync and multi-user editing.

## Success criterion

A user creates a choreography of several scenes, sets the dancers' movement paths and watches the whole choreography as one continuous animation. The contact person, a choreography student and dance coach, confirmed it in the user test (see "User test and feedback").

## Setup

The app runs locally against a local Supabase (see "Local development") and is deployed to Vercel against a hosted Supabase project (see "Deployment").

### Deployment

Hosting: Vercel for the app, a hosted Supabase project (free tier, EU region) for Postgres and Auth. The Vercel project belongs to Tanel Metshein (W1ttyRat). The Supabase project `tantsukava` (West EU, Ireland) lives in the "argoluur's tp" organization. Production URL: https://dance-choreography-planner.vercel.app. Agents and CI never change hosted data; the steps below are done by humans.

The Vercel GitHub app is not installed on the course organization, so Vercel deploys from a fork, `W1ttyRat/Dance-choreography-planner`, not from the organization repo. After each merge to main in the organization repo, sync the fork so production updates:

```sh
gh repo sync W1ttyRat/Dance-choreography-planner
```

Environment variables (names only, set in the Vercel project settings for Production and Preview):

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL from the hosted Supabase dashboard (Project Settings, API) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key from the same page |

The Google client ID and secret are not Vercel variables. They are set in the Supabase dashboard (step 3).

One-time setup, in this order:

1. **Supabase project (Tanel).** Create a project in an EU region. Link it locally with `npx supabase link --project-ref <ref>`.
2. **Vercel project (Tanel).** Fork the repo to your own GitHub account, give the Vercel GitHub app access to the fork, import it, keep the Next.js defaults and add the two variables above. Note the production URL.
3. **Google sign-in (Tanel).**
   - In Google Cloud, create an OAuth client (Web application). Add `https://<project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI.
   - Set the OAuth consent screen publishing status to "In production", so any Google account can sign in.
   - In the Supabase dashboard, Authentication, Providers, enable Google and paste the client ID and secret.
4. **Supabase redirect URLs (Tanel).** In Authentication, URL Configuration, set Site URL to the production URL and add Redirect URLs `https://<production-domain>/**` and a Vercel preview wildcard, `https://*-<vercel-team-slug>.vercel.app/**`. Check the exact preview URL pattern in the Vercel dashboard.
5. **First migration push.** After the database PR is merged to main, run `npx supabase db push` (see below).
6. **Verify.** Open the production URL, sign in with Google and check that `/` loads with your name. Then open a Vercel preview URL and sign in there too.

#### Migrations

Migrations live in `supabase/migrations` and are the only way to change the schema, never Studio. After each migration PR is merged to main, Tanel runs from an up-to-date main:

```sh
npx supabase db push
```

`db push` changes the hosted database, so run it only after the team approves the merged PR. It is not automated in CI.

Migrations are additive only: add tables, columns, constraints and functions, but never drop or rename anything. Older Vercel previews share the hosted database, so a destructive migration would break them. To retire a column, stop using it in code and leave it in the database.

### Local development

Stack: Next.js (App Router, TypeScript strict, Tailwind), Supabase (Postgres, Auth), Vitest, Playwright.

Requirements: Node.js 24 and Docker (Docker Desktop on Windows and macOS).

1. Install dependencies:
   ```sh
   npm install
   ```
2. Start local Supabase (Postgres, Auth and Studio in Docker):
   ```sh
   npx supabase start
   ```
   `npx supabase status` prints the local API URL, the publishable key and the Studio URL.
3. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `npx supabase status`.
4. For local Google sign-in, set `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in `supabase/.env` (git-ignored) or in your shell, then restart Supabase with `npx supabase stop` and `npx supabase start`. `supabase/config.jsonc` reads them from there. The Google OAuth client must list `http://127.0.0.1:54321/auth/v1/callback` as an authorized redirect URI. The email provider is enabled locally so Playwright can sign in a seeded test user. The hosted project uses Google only.
5. Start the app and open it at http://127.0.0.1:3000 (not `localhost`: local Supabase Auth only redirects back to its `site_url`, which is `127.0.0.1`):
   ```sh
   npm run dev
   ```

### Sign-in

Signed-out users are sent to `/login`, which has a "Logi sisse Google'iga" button. Google returns to `/auth/callback`, which exchanges the code for a session and opens `/`. `proxy.ts` refreshes the session on every request and verifies it with `getClaims()`. The "Logi välja" button on `/` signs out and returns to `/login`.

Never commit `.env.local`, `supabase/.env` or any secret value. `.env.example` holds variable names only.

### Choreographies

`/` lists the signed-in user's choreographies and has a form to create one (title 1–100 characters, stage width and depth 1–50 m, default 10 × 8; creating also creates "Stseen 1" through `create_choreography`). Each item can be renamed and resized under "Muuda" (the note "Mõõtude muutmine venitab paigutust" is shown) and deleted after a `confirm()`. The list is read per request through the user's session and RLS, never from a shared cache. Server Actions in `app/choreographies/actions.ts` check the session and validate input with the type guards in `lib/choreography-input.ts` before writing.

### Dancers

Each title in the list opens `/choreographies/[id]`. Its dancer panel adds a dancer (next unused number as label, gender `naine`, at the first free slot of a 6×5 grid in the shown scene, at the same spot in every scene; disabled at 30), edits the label (1–3 characters, unique ignoring case, saved on blur or Enter) and the gender, and deletes a dancer from every scene after a `confirm()`. Add and delete go through `add_dancer` and `delete_dancer`, so every scene changes or none. The page shows "Salvestatud", "Salvestan…" or "Salvestamine ebaõnnestus" with "Proovi uuesti", which resends the failed change. Dancer edits are blocked while a save runs or has failed, so a failed change is never hidden by a later one. The shown scene is the `scene` search param (`/choreographies/[id]?scene=<scene id>`), falling back to the first scene. Gender colors are the theme colors `mees` (`blue-600`) and `naine` (`pink-500`) in `app/globals.css`, used as `bg-mees`, `fill-naine` and so on. The dancer type guards are in `lib/dancers.ts`.

### Stage

The page shows the stage above the dancer panel, for the shown scene: an SVG with the stage's aspect ratio, "Publik" along the bottom edge, meter labels on the top and left edges (every 1 m up to 20 m wide, every 5 m beyond), a `slate-50` background and a 1 m `slate-300` grid. The "Ruudustik" checkbox hides the grid; it is on by default and not saved. Dots use the gender colors with a white label and thin dark outline, and a selected dot gets a dark ring. Dots drag with pointer events (mouse and touch), are clamped to the stage and save on pointer up through `moveDancer`, which sends only that dancer's new spot so waypoints and other dancers are never overwritten. The stage has its own save state ("Salvestatud", "Salvestan…", "Salvestamine ebaõnnestus" with "Proovi uuesti"), and dragging is blocked while a save runs or has failed. Position type guards and helpers are in `lib/positions.ts`.

### Scenes

The scene panel above the stage lists the scenes in order. "Vali" links to `?scene=<scene id>` and shows that scene on the stage; the shown scene is marked "Valitud". "Lisa stseen" appends a scene named "Stseen N" (N is the scene count plus one) with a copy of the last scene's positions and no waypoints, then shows it. The name is saved on blur or Enter, trimmed, 1–60 characters. "Üles" and "Alla" reorder through `reorder_scenes`, which clears the waypoints of scenes whose previous scene changed. "Kustuta" asks with `confirm()`, is disabled on the last remaining scene and deletes through `delete_scene`. The panel has its own save state with "Proovi uuesti", and scene edits are blocked while a save runs or has failed. Each scene after the first has an "Üleminek (s)" number input (step 0.5, range 0.5–60, default 4; the first scene has none). It saves on blur or Enter through `setTransitionDuration`, which checks the value with `isTransitionSeconds` and refuses the first scene; a value outside the range shows an Estonian error and is not saved. The name, id-list and duration guards are in `lib/scenes.ts`.

### Path and timing math

`lib/paths.ts` holds the pure path and timeline functions (no React or DOM). `buildPath(from, waypoints, to)` drops any point within 1e-9 of the point before it; one point left means the dancer stays put, two points a straight line, and more a centripetal Catmull-Rom curve (alpha 0.5) with phantom end points `2·P0 − P1` and `2·Pn − Pn−1`. `pointAt(path, t)` returns the position at time fraction `t`, parameterized by arc length so the dancer moves at constant speed. `frameAt(transitions, start, elapsed)` turns playback time into the scenes to interpolate between: from start scene K, a 1 s hold (`HOLD_SECONDS`), the transition to K+1 over its `transition_seconds`, another hold, and so on, ending on the last scene. `timelineDuration` gives the total length.

### Path editing

In every scene after the first, the stage draws each dancer's path from their spot in the previous scene (a thin, semi-transparent line in the gender color, built with `buildPath`); the first scene shows no paths, and a dancer who does not move has no path. Click or tap a path to add a waypoint on it, in path order (`insertWaypoint` in `lib/paths.ts` snaps the new point to the nearest spot on the drawn curve, so the path stays close to where it was). Selecting a dancer shows that dancer's waypoints as handles: drag one to move it, or select it and press "Kustuta punkt" or the Delete key to remove it. A path takes at most 20 waypoints. Each edit saves on pointer up through `saveWaypoints`, which replaces one dancer's waypoint list in one scene and refuses the first scene. Moving a dancer keeps their waypoints, and the path follows the dot. Edits use the stage's save state and are blocked while a save runs or has failed.

### Playback

The "Esita" button in the editor opens `/choreographies/[id]/play`, which shows the whole choreography as an animation: dots only, with no paths or editing handles, and the grid off by default (the "Ruudustik" toggle is not saved). "Esita" starts, "Paus" pauses and "Jätka" resumes from the same moment; after the last scene it stops, and "Esita uuesti" starts over from the chosen scene. The "Alusta stseenist" dropdown picks the starting scene, and changing it stops playback at that scene. There is no scrubber and no music sync. The timeline is `frameAt` (a 1 s hold at each scene, then the transition over the scene's `transition_seconds`), the paths are built once with `buildScenePaths`, and `spotsAt` gives each dancer's position at a frame, moving at constant speed along the path and arriving exactly when the transition ends. The animation runs on `requestAnimationFrame`, and a long gap between frames (a hidden tab) is capped so playback continues instead of jumping ahead. The stage drawing is shared with the editor in `app/choreographies/[id]/stage-frame.tsx`.

### Scripts

| Script | What it runs |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Next.js route type generation, then `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright end-to-end tests |
| `npm run test:db` | pgTAP database tests (`supabase test db`, needs local Supabase running) |

## Tests

CI (`.github/workflows/ci.yml`) runs on every PR and on pushes to main: lint, typecheck, Vitest, pgTAP against a local Supabase (`supabase start`, `supabase test db`) and Playwright against a built app. It needs no secrets and no Google env vars.

To run the same checks locally, start Supabase (`npx supabase start`), then:

```sh
npm run lint
npm run typecheck
npm test
npm run test:db
npx playwright install chromium   # once
```

Playwright reads the Supabase URL and key from the environment. In PowerShell:

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<PUBLISHABLE_KEY from npx supabase status>"
npm run test:e2e
```

`supabase/seed.sql` creates a local test user (`test@example.com`, local only). `e2e/auth.ts` signs it in through the local Supabase API and sets the session cookies, so the app needs no password sign-in UI.

### Database

`supabase/migrations` creates `choreographies` and `scenes` with CHECK constraints, RLS (owners only, no `anon` access) and the multi-row functions `create_choreography`, `reorder_scenes`, `delete_scene`, `add_dancer` and `delete_dancer`. Regenerate the TypeScript types after a schema change:

```powershell
npx supabase gen types typescript --local > lib/supabase/database.types.ts
```

Test results: the pgTAP suite (`supabase/tests/choreographies.test.sql` and `setup.test.sql`, 54 tests covering RLS, constraints, `updated_at` and the functions) and the Playwright tests pass. `e2e/main-flow.spec.ts` covers the main flow: create a choreography, add four dancers (two `mees`, two `naine`), place them, add a second scene, move dancers, add a waypoint, set a duration, reload to check it saved, then play and check the dots end at the second scene's positions. `e2e/smoke.spec.ts` checks the sign-in redirects. Vitest: 61 tests pass, including the position guards, moves and waypoint replacement in `lib/positions.test.ts`, the scene name, id-list and transition duration guards in `lib/scenes.test.ts`, and the path and timeline rules in `lib/paths.test.ts` (endpoints within 1e-9, distance travelled within 1e-3 of t × length, stay-put and duplicate-point cases, the timeline, waypoint insertion in path order, the playback positions: every dancer on their next spot when each transition ends, stay-put). CI passes on main (lint, typecheck, Vitest, pgTAP and Playwright).

## User test and feedback

The user test was held on 2026-12-02 with the contact person, a choreography student and dance coach. No recording, link to a recording or contact details are stored in this repository.

| Question | Result |
|---|---|
| Built a choreography of at least three scenes? | Yes |
| Set the dancers' movement paths between scenes? | Yes |
| Played it, and understood the animation? | Yes |
| Managed without help? | Yes, alone |
| Liked most | Adding the dancers' movements between scenes |
| Confusing or annoying | Nothing |
| Slow, broken or unclear | Nothing, everything worked |
| Missing for real use | Saving work with high numbers; nothing else. See "Saving and capacity" below |
| Would use it for a real dance? | Yes, the contact already wants to use it |

The success criterion is met: the contact created a choreography of several scenes, set the movement paths and watched it as one animation.

## Improvement and follow-up

The contact's first requested change: choose the shape of a dancer instead of a dot, for example a U or a V. Today every dancer is a circle in the gender color with a short label.

This is a justified follow-up, not part of the three agreed features, and it is handled as a separate M4 issue. It touches the stage editor, the playback view and the dancer data: dancers are stored as JSON `{ id, label, gender }`, so a shape field needs no database migration, but the type guards in `lib/dancers.ts` and the dancer panel change. Sharing and video export stay later follow-ups without a milestone.

## Requirements status

| Requirement | Status |
|---|---|
| Feature 1: choreographies, dancers, scenes, placing dancers | Done |
| Feature 2: paths with waypoints and transition duration | Done |
| Feature 3: playback as one animation | Done |
| A user can never read or change another user's choreography | Done, shown by the pgTAP tests (54) |
| Every dancer arrives at their next position when the transition ends | Done, shown by the Vitest tests and the Playwright main flow |
| Lint, typecheck and all tests pass in CI | Done, CI is green on main |
| The contact builds a choreography of at least three scenes with paths and plays it | Done, in the user test |
| All three features work on the production Vercel deployment with the hosted Supabase project | Not confirmed: production still runs an older build until the fork is synced (see Known limitations) |

Not done, by agreement: sharing a choreography, video export, music sync, multi-user editing and a phone layout. The shape of a dancer (above) is the first follow-up.

### Saving and capacity

**Is a choreography saved safely?** Yes. Every completed edit (a dancer dropped, a name confirmed, a waypoint moved) is written straight to Postgres. "Salvestatud" appears only after the database has confirmed the write. If a write fails, the app shows "Salvestamine ebaõnnestus" with "Proovi uuesti" and blocks further edits until the save succeeds, so a failed save is never silent. Changes that touch several rows (adding or deleting a dancer, reordering or deleting scenes) run as one database function and either fully happen or do not happen at all. Row-level security gives each user access to their own choreographies only. This is covered by the pgTAP tests (54) and by the Playwright flow, which reloads the page and checks that everything was saved.

**How many choreographies can one user save?** The app sets no limit on the number of choreographies, scenes or users. The limits are per choreography (30 dancers, 20 waypoints per path) and the size of the database. The Supabase free plan includes 500 MB. These sizes are estimates, not measurements: a typical choreography (15 dancers, 10 scenes, a few waypoints) takes about 30–50 KB, so roughly 10,000 fit. A choreography at every limit takes about 500 KB, so roughly 1,000 of those fit. For one user this is effectively unlimited.

**The user test remark "saving work with high numbers"** is recorded as the contact said it. If it means more than 30 dancers, that is a rule change and a separate follow-up.

Known limitations:

- Production runs an older build (checked 2026-12-02: the fork's main was behind this repository's main): Vercel deploys from the fork `W1ttyRat/Dance-choreography-planner`, whose main was behind this repository's main. Sync the fork and apply pending migrations (the steps in the deployment section), then verify sign-in and one full flow on production.
- The free Supabase plan has no automatic backups, and free projects pause after about a week without activity. The app has no export.
- Closing the tab while "Salvestan…" is shown loses that one edit; two tabs editing the same choreography are last write wins.
- Touch input uses pointer events but was not tested on a touch device.
- The stage editor and the dancer panel save separately, so an edit in one while the other is still saving the same scene can lose one of the two changes. Edits within the stage editor itself are blocked while a save runs.
- Playback smoothness was not measured on slow devices.

## Team

Everyone worked from their own GitHub account on their own issues, and teammates reviewed each other's pull requests.

| Member | GitHub | Role | Issues |
|---|---|---|---|
| Tanel Metshein | W1ttyRat | DB & quality | #3 CI, #4 database schema, RLS, functions and pgTAP tests, #6 deployment and its documentation, #13 transition duration, #15 Playwright main flow |
| Gert Matthias Eljas | GertMatthias | FE & UX | #1 project rules and README, #7 choreography list, #9 stage editor, #12 path editing, #14 playback, #16 this documentation |
| Argo Luur | argoluur | BE & security | #2 scaffold, #5 Google sign-in, #8 dancers, #10 scenes, #11 path geometry and timeline |
