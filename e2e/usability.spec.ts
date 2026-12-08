import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { testOrigin } from "./environment";
import { mainNavigation } from "./navigation";
import { accounts, resetFixtures, testPrisma } from "./seed";

const listUrl = "/en/lists/e2e-design";
const wishUrl = `${listUrl}/wishes/e2e-design-wish`;

// macOS Safari includes links in keyboard navigation with Option-Tab.
const nextLinkKey = (browserName: string) =>
  browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";

const signIn = async (page: Page) => {
  await page.goto("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(accounts.owner.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill(accounts.owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/lists$/);
};

const checkPage = async (page: Page) => {
  await expect(page.locator("[data-loading-preview]")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
};

test.beforeEach(async () => {
  await resetFixtures();
  const prisma = testPrisma();
  try {
    await prisma.premiumGrant.create({
      data: {
        userId: "e2e-owner",
        startsAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await prisma.wishlist.create({
      data: {
        id: "e2e-design",
        title: "Little joys for everyday life",
        description:
          "A few thoughtful things for slow mornings and new adventures.",
        ownerId: "e2e-owner",
        publication: "PUBLISHED",
        reservationsEnabled: true,
        memberships: {
          create: [
            { userId: "e2e-owner", role: "ADMIN" },
            { userId: "e2e-member", role: "ADMIN" },
          ],
        },
        wishes: {
          create: [
            {
              id: "e2e-design-wish",
              title: "A handmade coffee cup",
              description:
                "Something to make the first coffee of the day feel special.",
              priceMinor: 2400,
              currency: "EUR",
              priority: 4,
              authorId: "e2e-owner",
            },
            {
              title: "A book for a rainy afternoon",
              priceMinor: 1800,
              currency: "EUR",
              priority: 3,
              authorId: "e2e-owner",
            },
            {
              title: "A weekend adventure",
              description: "A little time outdoors.",
              authorId: "e2e-owner",
            },
          ],
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`public screens are accessible in ${theme} mode`, async ({
    page,
  }, info) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    for (const path of [
      "/",
      "/en/sign-in",
      "/en/sign-up",
      "/en/browse?view=wishes",
      listUrl,
      wishUrl,
    ]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveClass(new RegExp(theme));
      await checkPage(page);
      expect(errors).toEqual([]);
      if (path === "/" || path.startsWith("/en/browse")) {
        await page.screenshot({
          path: info.outputPath(path === "/" ? "home.png" : "browse.png"),
          fullPage: true,
        });
      }
    }
  });

  test(`account, editors, and sharing are accessible in ${theme} mode`, async ({
    page,
  }, info) => {
    test.setTimeout(120000);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await signIn(page);
    for (const path of [
      "/en/lists",
      "/en/lists/new",
      listUrl,
      `${listUrl}/edit`,
      `${wishUrl}/edit`,
      `${listUrl}/wishes/new`,
      `${listUrl}/sharing`,
      `${listUrl}/guest-links`,
      "/en/reservations",
      "/en/account/profile",
      "/en/account/plan",
      "/en/account/delete",
    ]) {
      await page.goto(path);
      await checkPage(page);
      if (
        path === listUrl ||
        path === "/en/lists/new" ||
        path === "/en/account/profile" ||
        path === `${listUrl}/wishes/new` ||
        path.endsWith("/edit") ||
        path.endsWith("/sharing") ||
        path.endsWith("/guest-links")
      ) {
        await page.screenshot({
          path: info.outputPath(
            path === listUrl
              ? "list.png"
              : path === "/en/lists/new"
                ? "new-list.png"
                : path === "/en/account/profile"
                  ? "profile.png"
                  : path === `${listUrl}/wishes/new`
                    ? "new-wish.png"
                    : path === `${listUrl}/edit`
                      ? "list-settings.png"
                      : path.endsWith("/edit")
                        ? "editor.png"
                        : path.endsWith("/sharing")
                          ? "sharing.png"
                          : "guest-links.png",
          ),
          fullPage: true,
        });
      }
    }
    const tree = await page.getByRole("main").ariaSnapshot();
    expect(tree).toContain('heading "Delete your account"');
    expect(tree).toContain('textbox "Current password"');
  });
}

test("narrow navigation, expanded filters, text resizing and reduced motion", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await signIn(page);
  const navigation = mainNavigation(page);
  await expect(
    navigation.getByRole("link", { name: "My lists", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await navigation.getByRole("link", { name: "Browse", exact: true }).click();
  await expect(
    navigation.getByRole("link", {
      name: "Browse",
      exact: true,
    }),
  ).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Wishes", exact: true }).click();
  await expect(page.getByLabel("Minimum price")).toBeHidden();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const summary = page.getByText("Price and priority filters", { exact: true });
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Minimum price")).toBeVisible();
  await page.getByLabel("Currency", { exact: true }).selectOption("EUR");
  await expect(page).toHaveURL(/currency=EUR/);
  await expect(page.getByLabel("Minimum price")).toBeVisible();
  await checkPage(page);
  await page.screenshot({
    path: info.outputPath("narrow-filters.png"),
    fullPage: true,
  });
  // 320 CSS px covers reflow at 400% on a 1280px viewport; additionally check 200% text.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("large-text.png"),
    fullPage: true,
  });
  const motion = await page
    .getByRole("main")
    .evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(motion).toBe("0s");
  for (const path of [
    "/en/lists",
    "/en/lists/new",
    `${listUrl}/edit`,
    `${wishUrl}/edit`,
    `${listUrl}/wishes/new`,
    `${listUrl}/sharing`,
    `${listUrl}/guest-links`,
    "/en/account/profile",
  ]) {
    await page.goto(path);
    await expect(page.locator("[data-loading-preview]")).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      path,
    ).toBe(true);
  }
});

test("dates use the viewer's timezone and theme selection persists", async ({
  browser,
}) => {
  const expiresAt = new Date(Date.now() + 86400000);
  expiresAt.setUTCHours(23, 30, 0, 0);
  const prisma = testPrisma();
  try {
    await prisma.premiumGrant.updateMany({
      where: { userId: "e2e-owner" },
      data: { expiresAt },
    });
  } finally {
    await prisma.$disconnect();
  }
  const context = await browser.newContext({
    baseURL: testOrigin,
    locale: "fi-FI",
    timezoneId: "Europe/Helsinki",
    colorScheme: "light",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await signIn(page);
    await page.goto("/en/account/plan");
    const time = page.locator("main time").first();
    const expected = await time.evaluate((element) =>
      new Intl.DateTimeFormat("en-GB", {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(new Date(element.getAttribute("datetime")!)),
    );
    await expect(time).toHaveAttribute("datetime", expiresAt.toISOString());
    await expect(time).toHaveText(expected);
    expect(expected).not.toBe(
      new Intl.DateTimeFormat("en-GB", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(expiresAt),
    );
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(
      page.getByRole("button", { name: "Switch to light mode" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("header tools and all five destinations keep their rows as width and text size change", async ({
  browserName,
  page,
}, info) => {
  await signIn(page);
  for (const locale of ["en", "fi"]) {
    const names =
      locale === "fi"
        ? ["Selaa", "Omat listat", "Omat varaukset", "Suosikit", "Tili"]
        : ["Browse", "My lists", "My reservations", "Favorites", "Account"];
    const captions =
      locale === "fi"
        ? ["Selaa", "Listat", "Varaukset", "Suosikit", "Tili"]
        : ["Browse", "Lists", "Reservations", "Favorites", "Account"];
    await page.goto(`/${locale}/favorites`);
    const header = page.getByRole("banner");
    const signOut = header.getByRole("button", {
      name: locale === "fi" ? "Kirjaudu ulos" : "Sign out",
      exact: true,
    });
    const tools = [
      header.getByRole("link", { name: /^(Your account|Tilisi):/ }),
      signOut,
      header.getByRole("combobox"),
      header.getByRole("button", { name: /^(Switch to|Vaihda)/ }),
    ];
    const nav = mainNavigation(page, locale);
    const links = nav.getByRole("link");
    await expect(links).toHaveCount(5);
    await page.evaluate(() => document.fonts.ready);

    for (const [width, textSize, expectedCaptions] of [
      [1280, 100, names],
      [760, 100, captions],
      [352, 100, captions],
      [320, 100, captions],
      [320, 200, ["", "", "", "", ""]],
      [760, 200, captions],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
      }, textSize);
      const toolBoxes = await Promise.all(
        tools.map((tool) => tool.boundingBox()),
      );
      const first = toolBoxes[0]!;
      let rightEdge = 0;
      for (const box of toolBoxes) {
        expect(box).not.toBeNull();
        expect(
          Math.abs(box!.y + box!.height / 2 - (first.y + first.height / 2)),
          `${locale} header at ${width}px and ${textSize}% text`,
        ).toBeLessThan(1);
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.x).toBeGreaterThanOrEqual(rightEdge);
        rightEdge = box!.x + box!.width;
      }
      expect(rightEdge).toBeLessThanOrEqual(width);
      if (textSize === 100) await expect(signOut.locator("span")).toBeVisible();

      const bounds = await nav.boundingBox();
      const boxes = await links.evaluateAll((anchors: HTMLAnchorElement[]) =>
        anchors.map((anchor) => {
          const { top, left, right, width, height } =
            anchor.getBoundingClientRect();
          return {
            top,
            left,
            right,
            width,
            height,
            caption: anchor.innerText.trim(),
            fits: anchor.scrollWidth <= anchor.clientWidth,
          };
        }),
      );
      expect(boxes.map(({ caption }) => caption)).toEqual(expectedCaptions);
      for (const [index, box] of boxes.entries()) {
        await expect(links.nth(index)).toHaveAccessibleName(names[index]);
        expect(box.top).toBe(boxes[0].top);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.fits).toBe(true);
        expect(box.left).toBeGreaterThanOrEqual(bounds!.x);
        expect(box.right).toBeLessThanOrEqual(bounds!.x + bounds!.width + 0.1);
      }
      if (width === 320) {
        await header.screenshot({
          path: info.outputPath(`header-${locale}-${textSize}.png`),
        });
      }
    }

    await page.setViewportSize({ width: 320, height: 800 });
    await expect(links.nth(3)).toHaveAttribute("aria-current", "page");
    await links.nth(3).focus();
    await page.keyboard.press(nextLinkKey(browserName));
    const account = links.nth(4);
    await expect(account).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/${locale}/account/profile`);
    await expect(account).toHaveAttribute("aria-current", "page");
    await page.goto(`/${locale}/account/password`);
    await expect(account).toHaveAttribute("aria-current", "page");
    const audit = await new AxeBuilder({ page }).include("header").analyze();
    expect(audit.violations).toEqual([]);
  }
});

test("keyboard navigation places focus in the new page and preserves it when filtering", async ({
  browserName,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/en");
  const language = page.getByLabel("Language", { exact: true });
  const browse = mainNavigation(page, "en").getByRole("link", {
    name: "Browse",
  });
  const tab = nextLinkKey(browserName);

  await page.keyboard.press(tab);
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press(tab);
  await page.keyboard.press(tab);
  await expect(language).toBeFocused();
  await page.keyboard.press(tab);
  await page.keyboard.press(tab);
  await expect(browse).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page.getByRole("main")).toHaveCSS("outline-style", "none");
  await expect(page).toHaveTitle("Browse wishlists · Wishlist");
  await expect(browse).toHaveAttribute("aria-current", "page");

  const search = page.getByRole("searchbox", { name: "Search lists" });
  await search.fill("accessibility test with no matching lists");
  await expect(
    page
      .getByRole("form", { name: "Browse filters" })
      .locator('[aria-live="polite"]'),
  ).toHaveText("No results found");
  await expect(search).toBeFocused();

  const response = await page.goto("/fi/puuttuva/sivu");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Sivua ei löytynyt · Wishlist");
});

test("the yellow header tab travels from Browse to My lists", async ({
  page,
}) => {
  await signIn(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/en/browse");
  await page.waitForLoadState("networkidle");
  const nav = mainNavigation(page, "en");
  const browse = nav.getByRole("link", { name: "Browse", exact: true });
  const lists = nav.getByRole("link", { name: "My lists", exact: true });
  const border = nav.locator("[data-highlight-border]");

  await expect(border).toBeHidden();
  await nav.evaluate((navigation) => {
    const observer = new MutationObserver(() => {
      if (!navigation.hasAttribute("data-highlight-moving")) return;
      navigation.getAnimations({ subtree: true }).forEach((animation) => {
        animation.pause();
      });
      observer.disconnect();
    });
    observer.observe(navigation, {
      attributeFilter: ["data-highlight-moving"],
    });
  });
  const origin = await border.evaluate(
    (element) => element.getBoundingClientRect().x,
  );
  const browseX = (await browse.boundingBox())!.x;
  const listsX = (await lists.boundingBox())!.x;
  await lists.click();
  await expect(lists).toHaveAttribute("aria-current", "page");
  await expect(border).toBeVisible();
  const leftOffsets = await border.evaluate((element) => {
    const effect = element.getAnimations()[0]?.effect;
    if (!(effect instanceof KeyframeEffect)) return [];
    return effect
      .getKeyframes()
      .map(({ clipPath }) => Number.parseFloat(String(clipPath).split(" ")[3]));
  });
  expect(leftOffsets).toHaveLength(3);
  expect(leftOffsets[0]).toBeCloseTo(browseX - origin);
  expect(leftOffsets[1]).toBeCloseTo(listsX - origin + 2);
  expect(leftOffsets[2]).toBeCloseTo(listsX - origin);

  await nav.evaluate((navigation) => {
    navigation.getAnimations({ subtree: true }).forEach((animation) => {
      animation.play();
    });
  });
  await expect(border).toBeHidden();
  await expect(lists).toHaveCSS("background-color", "rgb(255, 216, 3)");
  await expect(lists).toHaveCSS("box-shadow", /0px 0px 0px 1px inset/);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await browse.click();
  await expect(browse).toHaveAttribute("aria-current", "page");
  await expect(border).toBeHidden();
});
