import type { Page } from "@playwright/test";

export const mainNavigation = (page: Page, locale = "en") =>
  page.getByRole("navigation", {
    name: locale === "fi" ? "Päänavigaatio" : "Main navigation",
    exact: true,
  });
