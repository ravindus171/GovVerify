import { test, expect, type Page } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
async function begin(page: Page, key: keyof typeof en) {
  if (key === "traffic") {
    await page.goto("/");
    await page.getByRole("button", { name: "Try an example" }).click();
  } else {
    await page.goto("/__dev/scenarios");
    await page.getByRole("link", { name: en[key], exact: true }).click();
  }
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expect(page).toHaveURL(/\/investigation\/demo-/);
}
test("traffic notice through findings, follow-up, editable draft and new investigation", async ({
  page,
}) => {
  await begin(page, "traffic");
  await expect(
    page.getByRole("heading", { name: "High risk", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Evidence", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Why did I get this result?" })
    .click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator(".conversation")).toContainText("contradicts");
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.getByLabel("Editable draft").fill("Fictional edit");
  await expect(page.locator('a[href*=".example"]')).toHaveCount(0);
  const prev = page.url();
  await page.getByRole("link", { name: "Start a new investigation" }).click();
  await expect(page.getByLabel("Message content")).toBeEmpty();
  await page.goto(prev);
  await expect(
    page.getByRole("heading", { name: /session is unavailable/i }),
  ).toBeVisible();
});
for (const [scenario, verdict] of [
  ["procedure", "consistent"],
  ["insufficient", "unverified"],
  ["partialCase", "partial"],
  ["interruptCase", "failed"],
  ["expiryCase", "expired"],
] as const) {
  test(scenario, async ({ page }) => {
    await begin(page, scenario);
    await expect(
      page.getByText(en[verdict], { exact: true }).first(),
    ).toBeVisible();
  });
}
test("clarification accepts a correction and unknown answer", async ({
  page,
}) => {
  await begin(page, "clarifyCase");
  await page.getByText("Correct a claim", { exact: true }).click();
  await page
    .getByLabel("Service", { exact: true })
    .fill("Fictional desk visit");
  await page.getByRole("button", { name: "I don’t know" }).click();
  await expect(
    page.getByRole("heading", { name: "Unverified", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("dd").getByText("Fictional desk visit"),
  ).toBeVisible();
});
test("each example URL is inert and checked separately", async ({ page }) => {
  await begin(page, "multiple");
  await expect(page.locator("summary", { hasText: "https://" })).toHaveCount(2);
  await expect(
    page.getByText("Live lookup unavailable in this demo."),
  ).toHaveCount(2);
  await expect(page.locator('a[href*=".example"]')).toHaveCount(0);
});
test("rejects broken image and flattens opaque redactions into submitted pixels", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Screenshot" }).click();
  await page.locator("input[type=file]").setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("not a bitmap"),
  });
  await expect(page.getByRole("alert")).toContainText("decodable");
  await page.goto("/__dev/scenarios");
  await page
    .getByRole("link", { name: "Use this synthetic screenshot" })
    .click();
  await page.getByText("Enter a rectangle", { exact: true }).click();
  await page.getByRole("button", { name: "Cover area" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expect(page).toHaveURL(/\/investigation\/demo-/);
  const image = page.locator('img[alt="Reviewed screenshot"]');
  await expect(image).toBeVisible();
  const pixel = await image.evaluate(async (el) => {
    const img = el as HTMLImageElement;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return Array.from(ctx.getImageData(82, 32, 1, 1).data);
  });
  expect(pixel).toEqual([16, 24, 32, 255]);
});
test("language switching and mobile keyboard navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Message", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Screenshot" })).toBeFocused();
  await page.getByRole("combobox").selectOption("si");
  await expect(page.locator("html")).toHaveAttribute("lang", "si");
  await page.getByRole("combobox").selectOption("ta");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ta");
  await page.getByRole("combobox").selectOption("en");
  await page.getByRole("button", { name: "Navigation menu" }).click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Government services" })
    .click();
  await page.getByRole("searchbox").fill("police");
  await expect(page.locator(".service-card")).toHaveCount(1);
  await page.getByRole("link", { name: "Police clearance" }).click();
  await expect(
    page.getByText("No reviewed information is available.").first(),
  ).toBeVisible();
  await page.goto("/emergency");
  await page.getByRole("button", { name: "I clicked a link" }).click();
  await expect(page.getByText(/Close the page/)).toBeVisible();
});
test("preserves active workspace on locale change and persists only language", async ({
  page,
}) => {
  await begin(page, "traffic");
  await expect(
    page.getByRole("heading", { name: "High risk", exact: true }),
  ).toBeVisible();
  const url = page.url();
  await page
    .getByRole("combobox", { name: "Interface language" })
    .selectOption("ta");
  await expect(page).toHaveURL(url);
  await expect(page.locator(".verdict")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([
    "govverify.locale",
  ]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});
test("real mode shows a transport failure without a fixture result", async ({
  page,
}) => {
  let posts = 0;
  await page.route("**/api/investigate", (r) => {
    posts++;
    return r.fulfill({ status: 503, body: "offline" });
  });
  await page.goto("http://127.0.0.1:5342");
  await expect(page.getByText("Demo mode", { exact: true })).toHaveCount(0);
  await page.getByLabel("Message content").fill("Synthetic real-adapter check");
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await expect(page.getByLabel("Message content")).toHaveValue(
    "Synthetic real-adapter check",
  );
  expect(posts).toBe(1);
});
for (const width of [360, 390, 768, 1024, 1440]) {
  test("responsive home at " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await expect(
      page.getByRole("heading", { name: "Verify before you trust." }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 390 || width === 1440)
      await page.screenshot({
        path: info.outputPath("home-" + width + ".png"),
        fullPage: true,
      });
  });
}
