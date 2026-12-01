import { expect, type Page, test } from "@playwright/test";

// Zoom (Andrew's request): Fit enlarges a small Capture to fill the editor, like it shrinks a big one, unless
// Settings > "Enlarge small images to fit" is off; and Zoom in / Zoom out step 5% at a time.

interface Bridge {
  simulateCapture(shot: { width: number; height: number; rgba: Uint8Array; capturedAt?: Date }): void;
}
type InPage = { __fakeBridge: Bridge };

test.use({ viewport: { width: 1000, height: 700 } });

async function capture(page: Page, width: number, height: number) {
  await page.waitForFunction(() => Boolean((window as unknown as { __fakeBridge?: unknown }).__fakeBridge));
  await page.evaluate(
    ({ width, height }) => {
      const rgba = new Uint8Array(width * height * 4).fill(128);
      for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
      (window as unknown as InPage).__fakeBridge.simulateCapture({ width, height, rgba, capturedAt: new Date() });
    },
    { width, height },
  );
  await expect(page.getByRole("img", { name: "Capture" })).toBeVisible();
}

const zoomPercent = async (page: Page) => Number((await page.getByLabel("Zoom level").textContent())!.replace("%", ""));

test("Fit enlarges a small Capture to fill the editor, past 100%", async ({ page }) => {
  await page.goto("/");
  await capture(page, 300, 200);
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(100);
  const well = (await page.locator(".well").boundingBox())!;
  const stage = (await page.locator(".stage").boundingBox())!;
  // One side fills the well up to the canvas margin (16 px each side); the whole image is visible.
  const filled = Math.max(stage.width / (well.width - 32), stage.height / (well.height - 32));
  expect(filled).toBeGreaterThan(0.97);
  expect(stage.width).toBeLessThanOrEqual(well.width);
  expect(stage.height).toBeLessThanOrEqual(well.height);
});

test("with Enlarge small images to fit off, a small Capture fits at 100%", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fake.imageSettings", JSON.stringify({ fitEnlarges: false })));
  await page.goto("/");
  await capture(page, 300, 200);
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  expect((await page.locator(".stage").boundingBox())!.width).toBe(300);
});

test("Zoom in and Zoom out step 5% at a time, from 100% and from a fitted level", async ({ page }) => {
  await page.goto("/");
  await capture(page, 300, 200);
  await page.getByRole("button", { name: "100%" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("105%");
  await page.getByRole("button", { name: "Zoom out" }).click();
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("95%");

  // From Fit (some level between the steps), Zoom in goes to the next multiple of 5%.
  await page.getByRole("button", { name: "Fit" }).click();
  const fitted = (await page.locator(".stage").boundingBox())!.width / 300;
  await page.getByRole("button", { name: "Zoom in" }).click();
  const next = Math.floor(fitted * 20 + 1e-6) * 5 + 5;
  await expect(page.getByLabel("Zoom level")).toHaveText(`${next}%`);
});
