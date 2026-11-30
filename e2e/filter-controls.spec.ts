import { expect, type Locator, test } from "@playwright/test";
import { resetFixtures, testPrisma } from "./seed";

test.beforeEach(async () => {
  await resetFixtures();
  const db = testPrisma();
  try {
    await db.wishlist.create({
      data: {
        id: "e2e-filter-list",
        title: "Filter books",
        ownerId: "e2e-owner",
        memberships: { create: { userId: "e2e-owner", role: "ADMIN" } },
        wishes: {
          create: [
            {
              title: "Alpha book",
              priceMinor: 1000,
              currency: "EUR",
              priority: 2,
            },
            {
              title: "Beta book",
              priceMinor: 2000,
              currency: "EUR",
              priority: 5,
            },
          ],
        },
      },
    });
  } finally {
    await db.$disconnect();
  }
});

async function expectAlignedControls(first: Locator, second: Locator) {
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  const [firstBox, secondBox] = await Promise.all([
    first.boundingBox(),
    second.boundingBox(),
  ]);
  expect(firstBox!.y).toBeCloseTo(secondBox!.y, 0);
  expect(firstBox!.height).toBeCloseTo(secondBox!.height, 0);
}

for (const locale of ["en", "fi"] as const) {
  const formName = locale === "fi" ? "Hakusuodattimet" : "Browse filters";
  test(`${locale}: each Browse tab keeps its search label at desktop and mobile widths`, async ({
    page,
  }) => {
    for (const [view, name] of [
      ["lists", locale === "fi" ? "Hae listoja" : "Search lists"],
      ["wishes", locale === "fi" ? "Hae toiveita" : "Search wishes"],
      ["users", locale === "fi" ? "Hae ihmisiä" : "Search people"],
    ]) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/${locale}/browse?view=${view}`);
      await expect(page.locator("[data-loading-preview]")).not.toBeVisible();
      const form = page.getByRole("form", { name: formName });
      const label = form.getByText(name, { exact: true });
      await label.click();
      const search = form.getByRole("searchbox", { name, exact: true });
      await expect(search).toBeFocused();
      await expect(label).toHaveCSS("position", "static");
      const sort = form.getByRole("combobox", {
        name: locale === "fi" ? "Järjestä" : "Sort by",
        exact: true,
      });
      await expectAlignedControls(search, sort);

      await page.evaluate(() => {
        document.documentElement.style.fontSize = "150%";
      });
      await expectAlignedControls(search, sort);
      await page.evaluate(() => {
        document.documentElement.style.removeProperty("font-size");
      });

      await page.setViewportSize({ width: 390, height: 800 });
      await expect(label).toHaveCSS("clip-path", "inset(50%)");
      await expect(search).toHaveAttribute("placeholder", name);
      const filters = form.getByRole("button", {
        name: locale === "fi" ? "Suodattimet" : "Filters",
        exact: true,
      });
      await expectAlignedControls(search, filters);
      await search.fill("book");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("q") === "book",
      );
      await expect(search).toHaveValue("book");
      await expect(search).toBeFocused();
    }
  });

  test(`${locale}: clearing the last advanced filter keeps its controls open and focused`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/browse?view=wishes&priority=4`);
    await expect(page.locator("[data-loading-preview]")).not.toBeVisible();
    const form = page.getByRole("form", { name: formName });
    const priority = form.locator('[name="priority"]');
    await priority.focus();
    await priority.selectOption("");
    await expect(page).toHaveURL((url) => !url.searchParams.has("priority"));
    await expect(page.locator("details")).toHaveJSProperty("open", true);
    await expect(priority).toBeFocused();
    await page.locator("details > summary").click();
    await expect(page.locator("details")).toHaveJSProperty("open", false);
  });

  test(`${locale}: browse filters update automatically and restore controls after clear and Back`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/browse?view=wishes&page=2`);
    await expect(page.locator("[data-loading-preview]")).not.toBeVisible();
    const form = page.getByRole("form", { name: formName });
    const search = form.getByRole("searchbox");
    const sort = form.locator('[name="sort"]');
    const currency = form.locator('[name="currency"]');
    const price = form.locator('[name="min"]');
    const priority = form.locator('[name="priority"]');
    const clear = page.getByRole("link", {
      name: locale === "fi" ? "Tyhjennä suodattimet" : "Clear filters",
      exact: true,
    });
    await expect(clear).toBeHidden();
    await search.fill("book");
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get("q") === "book" && !url.searchParams.has("page"),
    );
    await expect(search).toBeFocused();
    const filtersButton = page.getByRole("button", {
      name: locale === "fi" ? "Suodattimet" : "Filters",
      exact: true,
    });
    if (await filtersButton.isVisible()) await filtersButton.click();
    await sort.focus();
    await sort.selectOption("title");
    await expect(page).toHaveURL(/sort=title/);
    await expect(sort).toBeFocused();
    await expect(
      page.getByRole("heading", { name: "Alpha book", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Beta book", exact: true }),
    ).toBeVisible();
    await page
      .getByText(
        locale === "fi"
          ? "Rajaa hinnan ja tärkeyden mukaan"
          : "Price and priority filters",
        { exact: true },
      )
      .click();
    await currency.selectOption("EUR");
    await price.fill("15");
    await priority.selectOption("4");
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get("min") === "15" &&
        url.searchParams.get("priority") === "4" &&
        url.searchParams.get("currency") === "EUR",
    );
    await expect(
      page.getByRole("heading", { name: "Alpha book", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Beta book", exact: true }),
    ).toBeVisible();
    await clear.click();
    await expect(search).toHaveValue("");
    await expect(sort).toHaveValue("newest");
    await expect(currency).toHaveValue("");
    await page.goBack();
    await expect(search).toHaveValue("book");
    await expect(sort).toHaveValue("title");
    await expect(price).toHaveValue("15");
    await expect(priority).toHaveValue("4");
    await clear.click();
    await expect(search).toHaveValue("");
    await page.clock.install();
    await search.fill("discard this draft");
    await clear.click();
    await page.clock.fastForward(500);
    await expect(search).toHaveValue("");
    await expect(page).toHaveURL((url) => !url.searchParams.has("q"));
  });
}

test("typing through pending responses and composition preserves the latest search and focus", async ({
  page,
}) => {
  await page.goto("/en/browse?view=wishes");
  await expect(page.locator("[data-loading-preview]")).not.toBeVisible();
  const search = page.getByLabel("Search wishes");
  await page.route("**/browse?**", async (route) => {
    if (route.request().headers().rsc === "1") {
      const response = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.fulfill({ response });
    } else await route.continue();
  });
  const firstRequest = page.waitForRequest(
    (request) => new URL(request.url()).searchParams.get("q") === "Al",
  );
  await search.fill("Al");
  await firstRequest;
  await search.fill("Alpha book");
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("q") === "Alpha book",
  );
  await expect(search).toHaveValue("Alpha book");
  await expect(search).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Alpha book", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Beta book", exact: true }),
  ).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  await page.clock.install();
  await search.dispatchEvent("compositionstart");
  await search.fill("Beta");
  await page.clock.fastForward(1000);
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("q") === "Alpha book",
  );
  await search.dispatchEvent("compositionend");
  await page.clock.fastForward(400);
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === "Beta");
  await expect(search).toBeFocused();
  await search.fill("Alpha");
  await search.press("Enter");
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === "Alpha");
});
