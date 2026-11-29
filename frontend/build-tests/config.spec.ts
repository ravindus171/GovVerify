import { test, expect } from "@playwright/test";
import { cases } from "../src/api/fixtures";
test("default production hides examples and excludes developer routes", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5351");
  await expect(
    page.getByRole("heading", { name: "Verify before you trust." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try an example" }),
  ).toHaveCount(0);
  await page.getByLabel("Message content").fill(cases[0][1]);
  const isDemo = await page.getByText("Demo mode", { exact: true }).count();
  if (!isDemo)
    await page.route("**/api/investigate", (r) => r.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Start investigation" }).click();
  if (isDemo)
    await expect(
      page.getByRole("heading", { name: "High risk", exact: true }),
    ).toBeVisible();
  else await expect(page.getByRole("alert")).toContainText("unavailable");
  await page.goto("http://127.0.0.1:5351/__dev/scenarios");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
});
test("competition output enables a fictional sample and simulated investigation", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5352");
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(
    page.getByText("Fictional sample", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL("http://127.0.0.1:5352/");
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expect(
    page.getByRole("heading", { name: "High risk", exact: true }),
  ).toBeVisible();
  await page.goto("http://127.0.0.1:5352/__dev/scenarios");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
});
