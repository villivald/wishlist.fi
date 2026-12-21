import { expect, it, vi } from "vitest";
import { RequestError } from "../auth/api";
import { submitProfile, type Profile } from "./profile";

const original: Profile = {
  username: "original",
  name: null,
  description: null,
  image: null,
  premiumActive: false,
  showPremiumBadge: false,
  email: "private@example.test",
};
const input = {
  previousImageId: null,
  previousShowPremiumBadge: false,
  showPremiumBadge: false,
  photoAction: "keep" as const,
  previousUsername: original.username,
  previousName: null,
  previousDescription: null,
  username: "newname",
  name: "Aino",
  description: "",
};
const signal = new AbortController().signal;

it("checks a lost reply without resubmitting the profile", async () => {
  const offline = new RequestError("connection");
  const controller = {
    saveProfile: vi.fn().mockRejectedValue(offline),
    profile: vi
      .fn()
      .mockRejectedValueOnce(offline)
      .mockResolvedValue({
        ...original,
        name: input.name,
        username: input.username,
      }),
  };
  await expect(submitProfile(controller, input, "save", signal)).rejects.toBe(
    offline,
  );
  expect(controller.profile).not.toHaveBeenCalled();
  await expect(submitProfile(controller, input, "check", signal)).rejects.toBe(
    offline,
  );
  expect(await submitProfile(controller, input, "check", signal)).toBe("saved");
  expect(controller.saveProfile).toHaveBeenCalledTimes(1);
});

it("distinguishes an unchanged profile from a competing edit", async () => {
  const changed = { ...original, name: "Salla" };
  const controller = {
    saveProfile: vi.fn().mockRejectedValue(new RequestError("stale_version")),
    profile: vi.fn().mockResolvedValueOnce(original).mockResolvedValue(changed),
  };
  expect(await submitProfile(controller, input, "check", signal)).toBe(
    "original",
  );
  expect(controller.saveProfile).not.toHaveBeenCalled();
  expect(await submitProfile(controller, input, "save", signal)).toEqual(
    changed,
  );
  expect(controller.saveProfile).toHaveBeenCalledTimes(1);
});

it("never guesses which device sent a replacement or repeats the upload", async () => {
  const saved = {
    ...original,
    username: input.username,
    name: input.name,
    showPremiumBadge: true,
    image: {
      id: "replacement",
      alt: "Heart",
      width: 128,
      height: 128,
      variantWidths: [],
    },
  };
  const controller = {
    profile: vi.fn().mockResolvedValue(saved),
    saveProfile: vi.fn(),
  };
  const draft = {
    ...input,
    showPremiumBadge: true,
    photoAction: "replace" as const,
  };
  expect(await submitProfile(controller, draft, "check", signal)).toEqual(
    saved,
  );
  expect(controller.saveProfile).not.toHaveBeenCalled();
});

it("checks both the saved badge choice and photo removal after interruption", async () => {
  const removed = { ...original, username: input.username, name: input.name };
  const controller = {
    profile: vi
      .fn()
      .mockResolvedValueOnce({ ...removed, showPremiumBadge: true })
      .mockResolvedValue(removed),
    saveProfile: vi.fn(),
  };
  const draft = {
    ...input,
    previousShowPremiumBadge: true,
    previousImageId: "old",
    photoAction: "remove" as const,
  };
  expect(await submitProfile(controller, draft, "check", signal)).toMatchObject(
    { showPremiumBadge: true },
  );
  expect(await submitProfile(controller, draft, "check", signal)).toBe("saved");
  expect(controller.saveProfile).not.toHaveBeenCalled();
});
