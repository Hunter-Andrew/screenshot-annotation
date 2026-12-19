import { expect, type Page, test } from "@playwright/test";

// The Free tier's Library cap (Microsoft Store ticket 18), with the fake bridge set to Free (`?tier=free`).

type InPage = {
  __fakeBridge: {
    simulateCapture(shot: { width: number; height: number; rgba: Uint8Array; capturedAt?: Date }): void;
    libraryFiles: unknown[];
    libraryFolderOpened: number;
    setTier(status: unknown): void;
  };
};

async function capture(page: Page, minute: number) {
  const before = await page.evaluate(() => (window as unknown as InPage).__fakeBridge.libraryFiles.length);
  await page.evaluate((minute) => {
    const rgba = new Uint8Array(4 * 4 * 4).fill(minute * 10);
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
    (window as unknown as InPage).__fakeBridge.simulateCapture({ width: 4, height: 4, rgba, capturedAt: new Date(2026, 10, 15, 13, minute) });
  }, minute);
  await expect.poll(() => page.evaluate(() => (window as unknown as InPage).__fakeBridge.libraryFiles.length)).toBe(before + 1);
}

test("Free with 12 images: the strip and grid show 10, +2 on All Captures, and the upgrade card", async ({ page }) => {
  await page.goto("/?tier=free");
  await page.waitForFunction(() => Boolean((window as unknown as { __fakeBridge?: unknown }).__fakeBridge));
  for (let n = 0; n < 12; n++) await capture(page, n);

  const strip = page.getByRole("region", { name: "Library Strip" });
  const all = strip.getByRole("button", { name: /^All Captures \(10\)/ });
  await expect(all).toBeVisible();
  await expect(all).toContainText("+2");
  await expect(strip.getByRole("listitem")).toHaveCount(10);

  await all.click();
  const grid = page.getByRole("region", { name: "All Captures" });
  await expect(grid.getByText("10 captures")).toBeVisible();
  const card = grid.getByRole("complementary", { name: "Your older images are safe" });
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Open folder" }).click();
  expect(await page.evaluate(() => (window as unknown as InPage).__fakeBridge.libraryFolderOpened)).toBe(1);

  // Premium brings every image back at once.
  await page.evaluate(() =>
    (window as unknown as InPage).__fakeBridge.setTier({ tier: "premium", plan: "monthly", endsAt: null, trialDaysLeft: null, expiredNotice: null, offline: false }),
  );
  await expect(grid.getByText("12 captures")).toBeVisible();
  await expect(card).toHaveCount(0);
});
