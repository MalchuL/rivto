import { expect, test } from "@playwright/test";

test("releases the journal inspection handle and publishes a fresh one on remount", async ({
  page,
}) => {
  await page.goto("/");
  const journal = page.locator('[data-journal-document="today"]');
  await expect(journal.locator("[data-block-content]").first()).toBeVisible();
  const firstToken = await page.evaluate(() => Reflect.get(window, "__rivtoDemo").token);
  await page.evaluate(() => history.replaceState(null, "", "/?editors=2"));
  await journal.getByRole("checkbox", { name: "Always show drag handles" }).click();
  const left = page.locator('[data-multi-editor="left"]');
  await expect(left.locator("[data-block-content]").first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => Reflect.has(window, "__rivtoDemo"))).toBe(false);

  await page.evaluate(() => history.replaceState(null, "", "/"));
  await left.getByRole("checkbox", { name: "Always show drag handles" }).click();
  await expect(journal.locator("[data-block-content]").first()).toBeVisible();
  const secondToken = await page.evaluate(() => Reflect.get(window, "__rivtoDemo").token);
  expect(secondToken).not.toBe(firstToken);
});
