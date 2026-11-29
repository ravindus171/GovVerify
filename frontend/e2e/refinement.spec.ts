import { test, expect } from "@playwright/test";
import { cases } from "../src/api/fixtures";
test("single optional example preserves text on cancel and never submits itself", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Try an example" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Browse all examples" }),
  ).toHaveCount(0);
  const message = page.getByLabel("Message content");
  await message.fill("Fictional typed content");
  await page.getByRole("button", { name: "Try an example" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(message).toHaveValue("Fictional typed content");
  await page.getByRole("button", { name: "Try an example" }).click();
  await dialog.getByRole("button", { name: "Load example" }).click();
  await expect(message).toHaveValue(cases[0][1]);
  await expect(
    page.getByText("Fictional sample", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('a[href*=".example"]')).toHaveCount(0);
});
test("replacement protects attached image and URL input", async ({ page }) => {
  await page.goto("/__dev/scenarios");
  await page
    .getByRole("link", { name: "Use this synthetic screenshot" })
    .click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Try an example" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("tab", { name: "Website URL" }).click();
  await page.getByLabel("Link to investigate").fill("https://receipt.example");
  await page.getByRole("button", { name: "Try an example" }).click();
  await page.getByRole("button", { name: "Load example" }).click();
  await expect(
    page.getByRole("tab", { name: "Message", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Screenshot" }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.getByRole("tab", { name: "Website URL" }).click();
  await expect(page.getByLabel("Link to investigate")).toBeEmpty();
});
test("real-mode example uses normal transport only after explicit submit", async ({
  page,
}) => {
  let posts = 0;
  await page.route("**/api/investigate", async (r) => {
    posts++;
    expect(r.request().postDataJSON().content).toBe(cases[0][1]);
    await r.fulfill({ status: 503, body: "unavailable" });
  });
  await page.goto("http://127.0.0.1:5342");
  await page.getByRole("button", { name: "Try an example" }).click();
  expect(posts).toBe(0);
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  expect(posts).toBe(1);
  await expect(page.locator(".verdict")).toHaveCount(0);
});
test("citation moves focus to its evidence record", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try an example" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await page.locator(".cited").first().click();
  await expect(page.locator(".source").first()).toBeFocused();
  await page.locator(".source summary").first().click();
  await expect(page.locator(".source")).toContainText("demo-1");
});
