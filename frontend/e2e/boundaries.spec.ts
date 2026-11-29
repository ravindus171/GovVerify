import { test, expect } from "@playwright/test";
const base = "http://127.0.0.1:5342";
const initial = {
  id: "test-session",
  revision: 0,
  status: "extracting",
  language: "en",
  claims: null,
  question: null,
  events: [],
  result: null,
  capabilities: { clarify: false, draft: false, followUp: false },
};
test("real adapter sends a flattened PNG and preferred language as multipart", async ({
  page,
}) => {
  let bytes = Buffer.alloc(0),
    encoding = "";
  await page.route("**/api/investigate", (route) => {
    const req = route.request();
    encoding = req.headers()["content-type"];
    bytes = Buffer.from(req.postDataBuffer() ?? []);
    return route.fulfill({
      json: { session: { ...initial, status: "failed" } },
    });
  });
  await page.goto(base);
  await page.getByRole("tab", { name: "Screenshot" }).click();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 50;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 50, 50);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "private-original.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page.getByText("Enter a rectangle", { exact: true }).click();
  await page.getByRole("button", { name: "Cover area" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expect(page).toHaveURL(/investigation\/test-session/);
  expect(encoding).toContain("multipart/form-data");
  const payload = bytes.toString("latin1");
  expect(payload).toContain("reviewed.png");
  expect(payload).toContain("preferred_language");
  expect(payload).not.toContain("private-original");
  const start = bytes.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const end = bytes.indexOf(Buffer.from("IEND"), start) + 8;
  expect(start).toBeGreaterThan(0);
  const pixel = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return Array.from(ctx.getImageData(6, 6, 1, 1).data);
  }, bytes.subarray(start, end).toString("base64"));
  expect(pixel).toEqual([16, 24, 32, 255]);
});
test("stop waiting locally and resume the same mock session", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try an example" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await page.getByRole("button", { name: "Stop waiting" }).click();
  await expect(
    page.getByText(/Server cancellation is unconfirmed/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Resume waiting" }).click();
  await expect(
    page.getByRole("heading", { name: "High risk", exact: true }),
  ).toBeVisible();
  const address = page.url();
  await page.getByRole("link", { name: "View service guide" }).click();
  await page.getByRole("link", { name: "Investigation workspace" }).click();
  await expect(page).toHaveURL(address);
  await expect(
    page.getByRole("heading", { name: "High risk", exact: true }),
  ).toBeVisible();
});
test("handles unavailable directory, retry, unknown route and unknown verdict", async ({
  page,
}) => {
  let down = true;
  await page.route("**/api/services", (r) =>
    r.fulfill(down ? { status: 503 } : { json: { services: [] } }),
  );
  await page.goto(base + "/services");
  await expect(page.getByRole("alert")).toBeVisible();
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: "No matching services" }),
  ).toBeVisible();
  await page.route("**/api/investigations/*/result", (r) =>
    r.fulfill({
      json: {
        session: {
          ...initial,
          status: "completed",
          result: { verdict: "safe" },
        },
      },
    }),
  );
  await page.goto(base + "/investigation/test-session");
  await expect(page.getByRole("alert")).toContainText("unexpected response");
  await page.goto("/unlisted");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
});
test("translated pages fit a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  for (const lang of ["si", "ta"]) {
    await page.locator("header select").selectOption(lang);
    for (const path of [
      "/",
      "/services",
      "/services/appointments",
      "/emergency",
      "/about",
    ]) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        lang + " " + path,
      ).toBe(true);
    }
  }
});
