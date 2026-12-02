// End-to-end test of the main flow: create a choreography, edit two scenes with a path, reload, then play it.
import { test, expect, type Page } from "@playwright/test";
import { signInAsTestUser } from "./auth";

type Spot = { x: number; y: number };

// Dot or waypoint centre as a fraction of the stage svg, so the editor and playback pages compare on equal terms.
async function fractionOf(page: Page, testId: string): Promise<Spot> {
  const svg = (await page.getByRole("img", { name: "Lava ülalt vaadatuna" }).boundingBox())!;
  // After the soft navigation to /play the hidden editor can still be in the DOM, so only visible dots count.
  const box = (await page.locator(`[data-testid="${testId}"]:visible`).boundingBox())!;
  return { x: (box.x + box.width / 2 - svg.x) / svg.width, y: (box.y + box.height / 2 - svg.y) / svg.height };
}

// Drags a dot to a spot given as a fraction of the stage svg, then waits for the save to finish.
async function dragDancer(page: Page, label: string, to: Spot) {
  const svg = (await page.getByRole("img", { name: "Lava ülalt vaadatuna" }).boundingBox())!;
  const box = (await page.getByTestId(`dancer-${label}`).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(svg.x + to.x * svg.width, svg.y + to.y * svg.height, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByText("Salvestan…")).toHaveCount(0);
  await expect(page.getByText("Salvestamine ebaõnnestus")).toHaveCount(0);
}

function expectNear(actual: Spot, expected: Spot) {
  // 1% of the stage is far smaller than a dot, and far larger than rounding in pixel measurements.
  expect(Math.abs(actual.x - expected.x)).toBeLessThan(0.01);
  expect(Math.abs(actual.y - expected.y)).toBeLessThan(0.01);
}

// Tall enough to show the whole stage, since the mouse cannot drag a dot to a point outside the viewport.
test.use({ viewport: { width: 1280, height: 1500 } });

test("create, edit, reload and play a two-scene choreography", async ({ context, page, baseURL }) => {
  await signInAsTestUser(context, baseURL!);

  await page.goto("/");
  // Creating keeps the user on the list; the new choreography is opened from there.
  const title = `E2E ${Date.now()}`;
  await page.getByLabel("Pealkiri").first().fill(title);
  await page.getByRole("button", { name: "Loo", exact: true }).click();
  await page.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(/\/choreographies\/[0-9a-f-]{36}$/);

  // Four dancers: two mees, two naine (new dancers default to naine).
  const addDancer = page.getByRole("button", { name: "Lisa tantsija" });
  for (let i = 1; i <= 4; i++) {
    await addDancer.click();
    await expect(page.getByTestId(`dancer-${i}`)).toBeVisible();
    await expect(page.getByText("Salvestan…")).toHaveCount(0);
  }
  for (const i of [0, 1]) {
    await page.getByLabel("Sugu").nth(i).selectOption("mees");
    await expect(page.getByText("Salvestan…")).toHaveCount(0);
  }

  // Scene 1: dancers in the four corners.
  const scene1: Record<string, Spot> = {
    "1": { x: 0.15, y: 0.15 },
    "2": { x: 0.85, y: 0.15 },
    "3": { x: 0.15, y: 0.85 },
    "4": { x: 0.85, y: 0.85 },
  };
  for (const [label, spot] of Object.entries(scene1)) await dragDancer(page, label, spot);

  // Scene 2 starts as a copy of scene 1; move two dancers, keep the other two still.
  await page.getByRole("button", { name: "Lisa stseen" }).click();
  await expect(page).toHaveURL(/scene=/);
  await expect(page.getByLabel("Üleminek (s)")).toBeVisible();
  const scene2: Record<string, Spot> = {
    "1": { x: 0.45, y: 0.4 },
    "2": { x: 0.55, y: 0.6 },
    "3": scene1["3"],
    "4": scene1["4"],
  };
  await dragDancer(page, "1", scene2["1"]);
  await dragDancer(page, "2", scene2["2"]);

  // Clicking the middle of dancer 1's straight path adds a waypoint.
  await page.getByTestId("path-1").click();
  await expect(page.getByTestId("waypoint-0")).toBeVisible();
  await expect(page.getByText("Salvestan…")).toHaveCount(0);

  const duration = page.getByLabel("Üleminek (s)");
  await duration.fill("1");
  await duration.press("Enter");
  await expect(page.getByText("Salvestan…")).toHaveCount(0);

  // Everything must come back from the database.
  await page.reload();
  await expect(page.getByLabel("Üleminek (s)")).toHaveValue("1");
  for (const [label, spot] of Object.entries(scene2)) expectNear(await fractionOf(page, `dancer-${label}`), spot);
  await page.getByTestId("dancer-1").click();
  await expect(page.getByTestId("waypoint-0")).toBeVisible();

  // Playback: 1 s hold, 1 s transition, 1 s hold. Dots must end on scene 2's positions.
  await page.getByRole("link", { name: "Esita" }).click();
  await expect(page).toHaveURL(/\/play$/);
  await page.getByRole("button", { name: "Esita", exact: true }).click();
  await expect(page.getByRole("button", { name: "Esita uuesti" })).toBeVisible({ timeout: 15_000 });
  for (const [label, spot] of Object.entries(scene2)) expectNear(await fractionOf(page, `dancer-${label}`), spot);
});
