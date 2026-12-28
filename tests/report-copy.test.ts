import { expect, it } from "vitest";
import { reportCopy } from "@/features/moderation/report-copy";
import { createText } from "@/i18n/text";

it.each([
  ["list", "Report list cover", "Ilmoita listan kansikuvasta"],
  ["wish", "Report wish photo", "Ilmoita toiveen kuvasta"],
  ["profile", "Report profile photo", "Ilmoita profiilikuvasta"],
] as const)("names only the attached photo on a %s", (kind, en, fi) => {
  const context = { kind, targetId: "item", title: "Kevät" };
  for (const locale of ["en", "fi"] as const) {
    const t = createText(locale);
    const direct = reportCopy(t, context);
    expect(direct.reportOnly).toBe(kind !== "profile");
    expect(direct.targets).toEqual([{ kind, targetId: "item" }]);
    expect(direct.menu).toContain(context.title);
    const withPhoto = reportCopy(t, { ...context, imageId: "photo" });
    expect(withPhoto.targets).toEqual([
      ...direct.targets,
      { kind: "image", targetId: "photo" },
    ]);
    expect(withPhoto.labels.image).toBe(locale === "fi" ? fi : en);
  }
});
