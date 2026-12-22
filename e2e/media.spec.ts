import { expect, type Page, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import {
  MAX_IMAGE_BYTES,
  MAX_SOURCE_IMAGE_BYTES,
} from "../src/features/media/types";
import { generateRandomToken, hashToken } from "../src/utils/crypto";
import { expectImageLoaded } from "./image-assertions";
import { testPrisma } from "./seed";

// Isolate each worker from the sample accounts used by Wishlist Sessions.
const owner = "media-" + randomBytes(10).toString("hex");
const listId = owner + "-list";
const listUrl = "/en/lists/" + listId;
const wishUrl = listUrl + "/wishes/" + owner + "-wish";
const largePhoto = () =>
  sharp({
    create: {
      width: 5664,
      height: 4248,
      channels: 3,
      background: "gray",
      noise: { type: "gaussian", mean: 125, sigma: 23 },
    },
  })
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 90 })
    .toBuffer();

const upload = async (page: Page, description: string, replacement = false) => {
  const editingWish = new URL(page.url()).pathname.includes("/wishes/");
  const buffer = await sharp({
    create: { width: 900, height: 600, channels: 3, background: "#467cb0" },
  })
    .png()
    .toBuffer();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "photo.png", mimeType: "image/png", buffer });
  await page
    .getByLabel(
      editingWish ? "Image description (optional)" : "Image description",
      { exact: true },
    )
    .fill(description);
  await page
    .getByRole("button", {
      name: editingWish
        ? "Save changes"
        : replacement
          ? "Replace image"
          : "Upload image",
      exact: true,
    })
    .click();
  if (editingWish) await expect(page).not.toHaveURL(/\/edit(?:\?|$)/);
  else
    await expect(
      page.getByRole("status", { name: "Save confirmation" }),
    ).toHaveText("Image saved.");
  const image = page.getByRole("img", { name: description, exact: true });
  await expect(image).toBeVisible();
  await expectImageLoaded(image);
  return (await image.getAttribute("src"))!;
};

test.beforeEach(async ({ context, baseURL }) => {
  const token = generateRandomToken();
  const prisma = testPrisma();
  try {
    await prisma.user.create({
      data: {
        id: owner,
        username: owner,
        email: owner + "@example.test",
        emailVerified: true,
        postingRulesVersion: 1,
        postingRulesAcceptedAt: new Date(),
      },
    });
    await prisma.session.create({
      data: {
        id: hashToken(token),
        userId: owner,
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await context.addCookies([
      { name: "session", value: token, url: baseURL! },
    ]);
    await prisma.wishlist.create({
      data: {
        id: listId,
        title: "Image test list",
        publication: "PUBLISHED",
        ownerId: owner,
        memberships: { create: { userId: owner, role: "ADMIN" } },
        wishes: {
          create: {
            id: owner + "-wish",
            title: "A camera",
            authorId: owner,
          },
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

test.afterEach(async () => {
  const prisma = testPrisma();
  try {
    await prisma.wishlist.deleteMany({ where: { id: listId, ownerId: owner } });
    await prisma.user.deleteMany({ where: { id: owner } });
  } finally {
    await prisma.$disconnect();
  }
});

test("resizes a large portrait locally and retains it after a failed replacement", async ({
  page,
  request,
}) => {
  const buffer = await largePhoto();
  expect(buffer.length).toBeGreaterThan(MAX_IMAGE_BYTES);
  expect(buffer.length).toBeLessThan(MAX_SOURCE_IMAGE_BYTES);
  await page.goto(wishUrl + "/edit");
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({
    name: "portrait.jpg",
    mimeType: "image/jpeg",
    buffer,
  });
  const alt = page.getByLabel("Image description (optional)", { exact: true });
  await alt.fill("Portrait");
  const prepared = () =>
    input.evaluate((el: HTMLInputElement) => el.files?.[0]?.size);
  const bytes = await prepared();
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThanOrEqual(MAX_IMAGE_BYTES);
  await input.setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "valid, still JPEG",
  );
  await expect(alt).toHaveValue("Portrait");
  expect(await prepared()).toBe(bytes);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page).toHaveURL(wishUrl);
  const image = page.getByRole("img", { name: "Portrait", exact: true });
  await expectImageLoaded(image);
  const output = await request.get((await image.getAttribute("src"))!);
  expect(await sharp(await output.body()).metadata()).toMatchObject({
    format: "webp",
    width: 1200,
    height: 1600,
  });
});

test("Finnish image selection preserves still WebP and rejects animation and extreme dimensions", async ({
  page,
}) => {
  await page.goto(wishUrl.replace("/en/", "/fi/") + "/edit");
  const input = page.locator('input[type="file"]');
  const alert = page.getByRole("main").getByRole("alert");
  const still = await sharp({
    create: { width: 40, height: 30, channels: 3, background: "blue" },
  })
    .webp({ lossless: true })
    .toBuffer();
  await input.setInputFiles({
    name: "still.webp",
    mimeType: "image/webp",
    buffer: still,
  });
  await expect(page.getByText("still.webp", { exact: true })).toBeVisible();
  const animated = await sharp(randomBytes(2 * 40 * 30 * 3), {
    raw: { width: 40, height: 60, channels: 3, pageHeight: 30 },
  })
    .webp({ delay: [120, 120], loop: 0 })
    .toBuffer();
  await input.setInputFiles({
    name: "animated.webp",
    mimeType: "image/webp",
    buffer: animated,
  });
  await expect(alert).toContainText("ilman animaatiota");
  const wide = await sharp({
    create: { width: 16385, height: 10, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  await input.setInputFiles({
    name: "wide.png",
    mimeType: "image/png",
    buffer: wide,
  });
  await expect(alert).toContainText("16 384");
  await expect(input).toHaveValue(/still\.webp$/);
});

test("wish creation previews an image, keeps it after validation and saves it with the wish", async ({
  page,
  request,
}, info) => {
  await page.goto(`${listUrl}/wishes/new`);
  const buffer = await sharp(randomBytes(900 * 600 * 3), {
    raw: { width: 900, height: 600, channels: 3 },
  })
    .png()
    .toBuffer();
  expect(buffer.length).toBeGreaterThan(1024 * 1024);
  await expect(
    page.getByLabel("Image (optional)", { exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Image (optional)", { exact: true }).setInputFiles({
    name: "camera.png",
    mimeType: "image/png",
    buffer,
  });
  await page
    .getByLabel("Image description (optional)", { exact: true })
    .fill("A blue camera for trips");
  await expect(
    page.getByRole("img", { name: "A blue camera for trips" }),
  ).toBeVisible();
  const cardPreview = page.getByRole("figure", { name: "Wish preview" });
  const thumbnail = cardPreview.locator("img");
  await expect(thumbnail).toBeVisible();
  await expect(thumbnail).toHaveJSProperty("complete", true);
  await page.getByRole("button", { name: "Remove selected image" }).click();
  await expect(thumbnail).toHaveCount(0);
  await expect(
    page.getByRole("img", { name: "A blue camera for trips" }),
  ).not.toBeVisible();
  await page
    .getByLabel("Image (optional)", { exact: true })
    .setInputFiles({ name: "camera.png", mimeType: "image/png", buffer });
  await page
    .getByLabel("Image description (optional)", { exact: true })
    .fill("A blue camera for trips");
  await page.getByLabel("Title", { exact: true }).fill("   ");
  await page
    .getByText("Description, price and priority", { exact: true })
    .click();
  await page
    .getByLabel("Description (optional)", { exact: true })
    .fill("For our next adventure.");
  await page.getByRole("button", { name: "Add wish", exact: true }).click();
  await expect(page.getByText("Enter a title", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Image (optional)", { exact: true }),
  ).toHaveValue(/camera\.png$/);
  await expect(
    page.getByLabel("Description (optional)", { exact: true }),
  ).toHaveValue("For our next adventure.");
  await expect(
    page.getByLabel("Image description (optional)", { exact: true }),
  ).toHaveValue("A blue camera for trips");
  await expect(
    page.getByRole("img", { name: "A blue camera for trips" }),
  ).toBeVisible();
  if (info.project.name === "mobile-chromium") {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.emulateMedia({ colorScheme: "dark" });
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("wish-image-creation.png"),
    fullPage: true,
  });
  await page.getByLabel("Title", { exact: true }).fill("A travel camera");
  await page.getByRole("button", { name: "Add wish", exact: true }).click();
  await expect(page).toHaveURL(/\/wishes\/(?!new$)[^/?]+$/);
  const image = page.getByRole("img", { name: "A blue camera for trips" });
  await expect(image).toBeVisible();
  await expectImageLoaded(image);
  expect((await request.get((await image.getAttribute("src"))!)).status()).toBe(
    200,
  );
  const prisma = testPrisma();
  try {
    expect(
      await prisma.wish.count({
        where: { wishlistId: listId, title: "A travel camera" },
      }),
    ).toBe(1);
  } finally {
    await prisma.$disconnect();
  }
});

test("invalid creation images do not create wishes, and image description can fall back to the title", async ({
  page,
}) => {
  await page.goto(`${listUrl}/wishes/new`);
  await page.getByLabel("Title", { exact: true }).fill("A new camera");
  await expect(
    page.getByLabel("Image (optional)", { exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Image (optional)", { exact: true }).setInputFiles({
    name: "fake.png",
    mimeType: "image/png",
    buffer: Buffer.from("not an image"),
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "valid, still JPEG",
  );
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "A new camera",
  );
  const prisma = testPrisma();
  try {
    expect(
      await prisma.wish.count({
        where: { wishlistId: listId, title: "A new camera" },
      }),
    ).toBe(0);
  } finally {
    await prisma.$disconnect();
  }
  await page.getByLabel("Image (optional)", { exact: true }).setInputFiles({
    name: "large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(MAX_SOURCE_IMAGE_BYTES + 1),
  });
  await expect(
    page.getByText("Choose an image up to 20 MB.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove selected image" }).click();
  const buffer = await sharp({
    create: { width: 80, height: 40, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  await page
    .getByLabel("Image (optional)", { exact: true })
    .setInputFiles({ name: "camera.png", mimeType: "image/png", buffer });
  await page.getByRole("button", { name: "Add wish", exact: true }).click();
  await expect(page).toHaveURL(/\/wishes\/(?!new$)[^/?]+$/);
  await expect(
    page.getByRole("img", { name: "A new camera", exact: true }),
  ).toBeVisible();
});

test("wish image editing uses the wish title when its image description is blank", async ({
  page,
}) => {
  await page.goto(`${wishUrl}/edit`);
  const buffer = await sharp({
    create: { width: 80, height: 40, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  await page.locator('input[type="file"]').setInputFiles({
    name: "camera.png",
    mimeType: "image/png",
    buffer,
  });
  const description = page.getByLabel("Image description (optional)", {
    exact: true,
  });
  await expect(description).not.toHaveAttribute("required");
  await description.fill("   ");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page).toHaveURL(wishUrl);
  await expect(
    page.getByRole("img", { name: "A camera", exact: true }),
  ).toBeVisible();
});

test("resizes a transparent cover above the pixel limit before uploading", async ({
  page,
  request,
}) => {
  const buffer = await sharp({
    create: {
      width: 5200,
      height: 4000,
      channels: 4,
      background: { r: 30, g: 60, b: 90, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();
  expect(buffer.length).toBeLessThan(MAX_IMAGE_BYTES);
  await page.goto(listUrl + "/edit");
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "transparent.png", mimeType: "image/png", buffer });
  await page
    .getByLabel("Image description", { exact: true })
    .fill("Transparent cover");
  await page.getByRole("button", { name: "Upload image", exact: true }).click();
  const cover = page.getByRole("img", {
    name: "Transparent cover",
    exact: true,
  });
  await expectImageLoaded(cover);
  const bytes = await request.get((await cover.getAttribute("src"))!);
  expect(await sharp(await bytes.body()).metadata()).toMatchObject({
    width: 1600,
    format: "webp",
    hasAlpha: true,
  });
});

test("list image upload, replacement, removal and revocation work through the UI", async ({
  page,
  request,
}, testInfo) => {
  await page.goto(`${listUrl}/edit`);
  const first = await upload(page, "A blue landscape");
  expect((await request.get(first)).status()).toBe(200);
  const second = await upload(page, "A second blue landscape", true);
  expect(second).not.toBe(first);
  expect((await request.get(first)).status()).toBe(404);
  await page.screenshot({
    path: testInfo.outputPath("image-editor.png"),
    fullPage: true,
  });
  if (testInfo.project.name === "mobile-chromium") {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.emulateMedia({ colorScheme: "dark" });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("image-editor-narrow-dark.png"),
      fullPage: true,
    });
  }
  await page.goto(listUrl);
  await expectImageLoaded(
    page.getByRole("img", { name: "A second blue landscape" }),
  );
  const cover = await page
    .getByRole("img", { name: "A second blue landscape" })
    .boundingBox();
  expect(cover?.width).toBeLessThanOrEqual(144);
  expect(cover?.height).toBeLessThanOrEqual(108);
  if ((page.viewportSize()?.width ?? 0) >= 760) {
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(title!.x).toBeGreaterThanOrEqual(cover!.x + cover!.width);
    expect(title!.y).toBeLessThan(cover!.y + cover!.height);
  }
  await page.screenshot({
    path: testInfo.outputPath("compact-list-cover.png"),
    fullPage: true,
  });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Hide list", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "List access", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "List visibility", exact: true }),
  ).toContainText("Hidden · Admins only");
  const revoked = await request.get(second, {
    headers: { "If-None-Match": '"old"' },
  });
  expect(revoked.status()).toBe(404);
  expect(revoked.headers()["cache-control"]).toContain("no-store");
  await page.goto(`${listUrl}/edit`);
  await page.getByRole("button", { name: "Remove image", exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Save confirmation" }),
  ).toHaveText("Image removed.");
  await expect(
    page.getByRole("button", { name: "Upload image", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(async (src) => (await fetch(src)).status, second),
  ).toBe(404);
});

test("wish images reject malformed files, survive errors and follow hidden access", async ({
  page,
  request,
}) => {
  await page.goto(`${wishUrl}/edit`);
  await page.locator('input[type="file"]').setInputFiles({
    name: "fake.png",
    mimeType: "image/png",
    buffer: Buffer.from("not an image"),
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "valid, still JPEG",
  );
  const src = await upload(page, "A camera on a blue background");
  expect((await request.get(src)).status()).toBe(200);
  await page.goto(listUrl);
  await expect(
    page.getByRole("img", { name: "A camera on a blue background" }),
  ).toBeVisible();
  await page.goto(wishUrl);
  await page.getByRole("button", { name: "Hide wish", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Show wish", exact: true }),
  ).toBeVisible();
  expect((await request.get(src)).status()).toBe(404);
  expect(
    await page.evaluate(async (url) => (await fetch(url)).status, src),
  ).toBe(200);
  await page.goto(`${wishUrl}/edit`);
  await page.locator('input[type="file"]').setInputFiles({
    name: "large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(MAX_SOURCE_IMAGE_BYTES + 1),
  });
  await expect(
    page.getByText("Choose an image up to 20 MB.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "A camera on a blue background" }),
  ).toBeVisible();
});

test("avatars are public only for public list owners, resized and removable", async ({
  page,
  request,
}) => {
  await page.goto("/en/account/profile");
  const buffer = await largePhoto();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "avatar.jpg", mimeType: "image/jpeg", buffer });
  await page
    .getByLabel("Image description", { exact: true })
    .fill("My portrait");
  await page.getByRole("button", { name: "Upload image", exact: true }).click();
  const avatar = page
    .getByRole("main")
    .getByRole("img", { name: "My portrait" });
  await expectImageLoaded(avatar);
  const src = (await avatar.getAttribute("src"))!;
  const response = await request.get(src);
  expect(response.status()).toBe(200);
  expect(await sharp(await response.body()).metadata()).toMatchObject({
    format: "webp",
    height: 512,
  });
  const prisma = testPrisma();
  try {
    await prisma.wishlist.update({
      where: { id: listId },
      data: { publication: "DRAFT" },
    });
  } finally {
    await prisma.$disconnect();
  }
  expect((await request.get(src)).status()).toBe(404);
  await page.getByRole("button", { name: "Remove image", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Upload image", exact: true }),
  ).toBeVisible();
  await expect(avatar).toHaveCount(0);
});

test("card previews choose private variants and revoke them after hiding", async ({
  page,
  request,
}) => {
  await page.goto(`${wishUrl}/edit`);
  const src = await upload(page, "Responsive camera");
  const original = await request.get(src);
  expect(await sharp(await original.body()).metadata()).toMatchObject({
    width: 900,
  });
  await page.goto("/en/lists");
  const preview = page
    .getByRole("main")
    .getByRole("img", { name: "Responsive camera" });
  await expectImageLoaded(preview);
  const selected = await preview.evaluate(
    (element: HTMLImageElement) => element.currentSrc,
  );
  const width = Number(new URL(selected).searchParams.get("w"));
  expect([200, 400, 800]).toContain(width);
  const response = await request.get(selected);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await sharp(await response.body()).metadata()).toMatchObject({
    width,
  });
  await page.goto(wishUrl);
  await page.getByRole("button", { name: "Hide wish", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Show wish", exact: true }),
  ).toBeVisible();
  expect((await request.get(selected)).status()).toBe(404);
  expect(
    await page.evaluate(async (url) => (await fetch(url)).status, selected),
  ).toBe(200);
});
