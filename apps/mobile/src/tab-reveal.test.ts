import { expect, it, vi } from "vitest";
import { tabReveal } from "./tab-reveal";

it("reveals cards together after the content and native images are ready", () => {
  const show = vi.fn();
  const tab = tabReveal(show);
  tab.track("cover");
  tab.track("cup");
  tab.displayed("cover");
  tab.content();
  expect(show).not.toHaveBeenCalled();
  tab.displayed("cup");
  expect(show).toHaveBeenCalledOnce();
  tab.finish();
  tab.displayed("cup");
  expect(show).toHaveBeenCalledOnce();
});

it("does not hold an empty result or error page", () => {
  const show = vi.fn();
  tabReveal(show).content();
  expect(show).toHaveBeenCalledOnce();
});

it("releases a photo that becomes unavailable and ignores later rows", () => {
  const show = vi.fn();
  const tab = tabReveal(show);
  const remove = tab.track("cup");
  tab.content();
  tab.track("next page");
  remove();
  expect(show).toHaveBeenCalledOnce();
});

it("can finish a slow handoff even if content and photos arrive later", () => {
  const show = vi.fn();
  const tab = tabReveal(show);
  tab.track("slow");
  tab.finish();
  expect(show).toHaveBeenCalledOnce();
  tab.content();
  tab.displayed("slow");
  expect(show).toHaveBeenCalledOnce();
});
