import { expect, type Page, test } from "@playwright/test";
import { decodePixels, hasChunk } from "../src/core/testing";
import { liveArea } from "./liveCanvas";

// The mouse pointer layer (ADR 0014) in real Chromium: the canvas and the Export, shown and hidden. The pointer here is a
// 10 x 10 red square whose right half is half transparent, at (20, 30) of a grey Capture.

interface InPage {
  __fakeBridge: { simulateCapture(shot: object): void; copiedImages: Uint8Array[] };
}

async function shoot(page: Page) {
  await page.goto("/");
  await expect(page.getByText(/to capture/)).toBeVisible();
  await page.evaluate(() => {
    const rgba = new Uint8Array(200 * 100 * 4).fill(100).map((v, i) => (i % 4 === 3 ? 255 : v));
    const pointer = new Uint8Array(400);
    for (let i = 0; i < 100; i++) pointer.set([255, 0, 0, i % 10 < 5 ? 255 : 128], i * 4);
    (window as unknown as InPage).__fakeBridge.simulateCapture({ width: 200, height: 100, rgba, pointer: { x: 20, y: 30, width: 10, height: 10, rgba: pointer } });
  });
  await expect(page.locator("canvas.lower-canvas")).toBeVisible();
  await page.getByRole("button", { name: "100%", exact: true }).click();
}

/** The canvas's pixel at (x, y) of the image. */
const live = async (page: Page, x: number, y: number) => (await liveArea(page, { x, y, w: 1, h: 1 }))?.data.slice(0, 3);

async function copied(page: Page) {
  const count = () => page.evaluate(() => (window as unknown as InPage).__fakeBridge.copiedImages.length);
  const before = await count();
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect.poll(count).toBe(before + 1);
  const png = Uint8Array.from(await page.evaluate(() => Array.from((window as unknown as InPage).__fakeBridge.copiedImages.at(-1)!)));
  const out = decodePixels(png);
  const at = (x: number, y: number) => out.rgba.slice((y * out.width + x) * 4, (y * out.width + x) * 4 + 3);
  return { png, at };
}

test("the Mouse button shows and hides the pointer on the canvas and in the copied image", async ({ page }) => {
  await shoot(page);
  const mouse = page.getByRole("button", { name: "Show mouse pointer" });
  await expect.poll(() => live(page, 22, 35)).toEqual([100, 100, 100]);
  expect((await copied(page)).at(22, 35)).toEqual([100, 100, 100]);

  await mouse.click();
  await expect(mouse).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => live(page, 22, 35)).toEqual([255, 0, 0]);
  await expect.poll(() => live(page, 19, 35)).toEqual([100, 100, 100]);
  const { png, at } = await copied(page);
  expect(at(22, 35)).toEqual([255, 0, 0]);
  const [r, g] = at(27, 35);
  expect(Math.abs(r! - 178)).toBeLessThanOrEqual(2);
  expect(Math.abs(g! - 50)).toBeLessThanOrEqual(2);
  for (const [x, y] of [[19, 35], [30, 35], [22, 29], [22, 40]] as const) expect(at(x, y)).toEqual([100, 100, 100]);
  for (const chunk of ["snAP", "snIM"]) expect(hasChunk(png, chunk)).toBe(false);

  await page.keyboard.press("Control+z");
  await expect.poll(() => live(page, 22, 35)).toEqual([100, 100, 100]);
});

test("a Crop cuts the pointer with the Capture it is on", async ({ page }) => {
  await page.goto("/");
  const png = await page.evaluate(async () => {
    const { encodeRgbaPng } = await import(/* @vite-ignore */ "/src/core/png.ts" as string);
    const { createFromCapture, exportPng } = await import(/* @vite-ignore */ "/src/core/annotatedImage.ts" as string);
    const { renderFinished } = await import(/* @vite-ignore */ "/src/canvas/renderFinished.ts" as string);
    const solid = (n: number, color: number[]) => Uint8Array.from({ length: n * 4 }, (_, i) => color[i % 4]!);
    const pointer = { x: 20, y: 30, width: 10, height: 10, shown: true, png: encodeRgbaPng(10, 10, solid(100, [255, 0, 0, 255])) };
    const image = createFromCapture(encodeRgbaPng(60, 60, solid(3600, [100, 100, 100, 255])), pointer);
    image.model.crop = { x: 25, y: 35, width: 20, height: 20 };
    return Array.from((await exportPng(image, renderFinished)) as Uint8Array);
  });
  const out = decodePixels(Uint8Array.from(png));
  const red = (x: number, y: number) => out.rgba[(y * out.width + x) * 4 + 1] === 0;
  expect([out.width, out.height]).toEqual([20, 20]);
  expect([red(0, 0), red(4, 4), red(5, 4), red(4, 5)]).toEqual([true, true, false, false]);
});
