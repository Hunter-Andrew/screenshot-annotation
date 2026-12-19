import { expect, test, type Page } from "@playwright/test";

// The first-run tutorial (Microsoft Store ticket 15). `?tutorial=1` makes the fake bridge a fresh install.

async function walk(page: Page) {
  const titles = ["Capture the screen", "Annotate", "Style panel", "Copy or save", "Library Strip", "Settings"];
  for (const [index, title] of titles.entries()) {
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toBeVisible();
    // The pop-up stays inside the window, and the ring is around its area.
    const box = (await dialog.boundingBox())!;
    const view = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
    expect(box.y + box.height).toBeLessThanOrEqual(view.height);
    const ring = page.locator(".tour-ring");
    if (await ring.count()) {
      const r = (await ring.boundingBox())!;
      // The pop-up does not cover the area it points at.
      const overlap = Math.max(0, Math.min(r.x + r.width, box.x + box.width) - Math.max(r.x, box.x)) * Math.max(0, Math.min(r.y + r.height, box.y + box.height) - Math.max(r.y, box.y));
      expect(overlap, title).toBeLessThan(r.width * r.height * 0.5);
    }
    await page.getByRole("button", { name: index === titles.length - 1 ? "Done" : "Next" }).click();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

for (const size of [{ width: 1280, height: 800 }, { width: 760, height: 520 }]) {
  test(`a fresh install walks through the tutorial once, inside a ${size.width}x${size.height} window`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/?tutorial=1");
    await walk(page);
    await page.reload();
    await expect(page.getByRole("button", { name: "Capture", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("Esc skips it for good, and Settings > Show the tutorial again brings it back", async ({ page, context }) => {
  await page.goto("/?tutorial=1");
  await expect(page.getByRole("dialog", { name: "Capture the screen" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog", { name: "Annotate" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const settings = await context.newPage();
  await settings.goto("/?tutorial=1#settings");
  await settings.getByRole("button", { name: "Show the tutorial again" }).click();
  await page.reload(); // the fake's editor is another page: it reads the cleared flag
  await expect(page.getByRole("dialog", { name: "Capture the screen" })).toBeVisible();
});
