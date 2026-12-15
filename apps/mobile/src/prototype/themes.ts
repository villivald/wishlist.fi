import type { ListThemeId } from "@/features/premium/themes";
import { art } from "./ui";

// Static requires let Metro include the same artwork as the web catalog.
export const covers: Record<ListThemeId, number> = {
  classic: art.citrus,
  festive: art.winter,
  birthday: art.party,
  cosmic: art.cosmos,
  minimal: art.waves,
  botanical: require("../../../../public/illustrations/themes/shin-bijutsukai-0031.webp"),
  wedding: require("../../../../public/illustrations/themes/occasion-love.webp"),
  playful: require("../../../../public/illustrations/themes/occasion-baby.webp"),
  geometry: require("../../../../public/illustrations/themes/electric-geometry.webp"),
};
