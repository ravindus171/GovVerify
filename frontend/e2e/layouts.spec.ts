import { test, expect } from "@playwright/test";
const pages = [
  ["home", "/"],
  ["directory", "/services"],
  ["guide", "/services/appointments"],
  ["emergency", "/emergency"],
  ["about", "/about"],
  ["missing", "/unlisted"],
  ["report", "/"],
] as const;
for (const [name, path] of pages) {
  test("page layout " + name, async ({ page }, info) => {
    await page.goto(path);
    if (name === "report") {
      await page.getByRole("button", { name: "Try an example" }).click();
      await page.getByRole("button", { name: "Start investigation" }).click();
      await expect(page.locator(".verdict")).toBeVisible();
    }
    await expect(page.locator("main h1")).toBeVisible();
    for (const width of [360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " " + width,
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(name + "-" + width + ".png"),
      });
    }
  });
}
test("directory loading, error and empty presentation", async ({
  page,
}, info) => {
  let finish: (() => void) | undefined;
  let fail = true;
  await page.route("**/api/services", async (route) => {
    if (fail) {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      await route.fulfill({ status: 503 });
    } else await route.fulfill({ json: { services: [] } });
  });
  await page.goto("http://127.0.0.1:5342/services");
  await expect(page.locator(".loading-state .skeleton").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("loading.png") });
  await expect.poll(() => !!finish).toBe(true);
  finish!();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.screenshot({ path: info.outputPath("error.png") });
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No matching services")).toBeVisible();
  await page.screenshot({ path: info.outputPath("empty.png") });
});
