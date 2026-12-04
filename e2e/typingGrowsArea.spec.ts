import { expect, type Page, test } from "@playwright/test";

// A box typed in past the Capture's edge, on the real Fabric canvas with the fake bridge: the area shown grows with
// it WHILE it is typed in (so the text never runs off the canvas out of sight), and becomes the image's own area,
// as one undo step with the typing, when the edit ends.

type InPage = {
  __fakeBridge: { simulateCapture(shot: { width: number; height: number; rgba: Uint8Array; capturedAt?: Date }): void };
};

test.use({ viewport: { width: 1100, height: 760 } });

async function openCapture(page: Page, width: number, height: number) {
  await page.goto("/");
  await page.waitForFunction(() => Boolean((window as unknown as { __fakeBridge?: unknown }).__fakeBridge));
  await page.evaluate(
    ({ width, height }) => {
      const rgba = new Uint8Array(width * height * 4).fill(255);
      (window as unknown as InPage).__fakeBridge.simulateCapture({ width, height, rgba, capturedAt: new Date() });
    },
    { width, height },
  );
  await expect(page.getByText(/Saved to/)).toBeVisible();
  await expect(page.locator(".canvas-container")).toHaveCount(1);
  await page.getByRole("button", { name: "100%" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  const stage = (await page.locator(".stage").boundingBox())!;
  return { at: (x: number, y: number) => ({ x: stage.x + x, y: stage.y + y }) };
}

const areaHeight = async (page: Page) => (await page.locator(".area").boundingBox())!.height;

test("typing lines past the bottom edge grows the area as they are typed, and the edit ending keeps it", async ({ page }) => {
  const view = await openCapture(page, 400, 200);
  await page.keyboard.press("t");
  const spot = view.at(100, 150);
  await page.mouse.click(spot.x, spot.y);
  await expect(page.locator("textarea")).toBeFocused();
  expect(await areaHeight(page)).toBe(200);

  for (let line = 0; line < 6; line++) {
    await page.keyboard.type(`line ${line}`);
    await page.keyboard.press("Enter");
  }
  // Still typing: the box reaches well below the Capture, and the area has grown to include it.
  await expect(page.locator("textarea")).toBeFocused();
  await expect.poll(() => areaHeight(page)).toBeGreaterThan(260);
  const whileTyping = await areaHeight(page);

  await page.keyboard.press("Escape");
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect.poll(() => areaHeight(page)).toBe(whileTyping);

  // One Undo takes back the box and the growth together.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => areaHeight(page)).toBe(200);
});

test("in Fit, editing a saved box near the bottom keeps typing going while the view re-fits to the grown area", async ({ page }) => {
  const view = await openCapture(page, 400, 200);
  await page.keyboard.press("t");
  const spot = view.at(300, 130);
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.type("go");
  await page.keyboard.press("Escape");
  await expect(page.locator("textarea")).toHaveCount(0);
  await page.getByRole("button", { name: "Fit" }).click();
  /** The area's height in Capture pixels, whatever the zoom. */
  const areaHeightNow = async () => {
    const area = (await page.locator(".area").boundingBox())!;
    const stage = (await page.locator(".stage").boundingBox())!;
    return Math.round(area.height / (stage.height / 200));
  };
  expect(await areaHeightNow()).toBe(200);

  const stage = (await page.locator(".stage").boundingBox())!;
  const scale = stage.width / 400;
  await page.mouse.dblclick(stage.x + 305 * scale, stage.y + 140 * scale);
  await expect(page.locator("textarea")).toBeFocused();
  await page.keyboard.press("End");
  // One long word: it wraps in the box, line after line, down past the bottom edge.
  await page.keyboard.type("ing_on_and_on_and_on_without_a_space");
  await expect.poll(areaHeightNow).toBeGreaterThan(240);
  await expect(page.locator("textarea")).toBeFocused();
  const whileTyping = await areaHeightNow();
  await page.keyboard.press("Escape");
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect.poll(areaHeightNow).toBe(whileTyping);
});
