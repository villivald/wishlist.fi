import { z } from "zod";
import { usernameSchema } from "@/features/auth/service/schemas";
import { parseDiscoveryQuery } from "@/features/discovery/service/query";
import { currencies } from "@/features/wish/utils/money";
import { locales } from "@/i18n/config";
import { maxSearchPage } from "@/utils/pagination";
import { pageQuery } from "./contracts";
import { category } from "./records";

const fields = z.strictObject({
  source: z.enum(["browse", "favorites"]),
  lang: z.enum(locales).optional(),
  view: category.optional(),
  page: pageQuery.pipe(z.int().max(maxSearchPage)),
  mode: z.enum(["pages", "count", "owners"]).optional(),
  q: z.string().max(120).trim().optional(),
  owner: usernameSchema.optional(),
  reservable: z.literal("on").optional(),
  sort: z
    .enum(["newest", "title", "priority", "price-low", "price-high"])
    .optional(),
  currency: z.enum(currencies).optional(),
  priority: z.enum(["1", "2", "3", "4", "5"]).optional(),
  min: z.string().trim().min(1).max(24).optional(),
  max: z.string().trim().min(1).max(24).optional(),
});
export const collectionQuery = fields.refine((input) => {
  const {
    view,
    mode,
    owner,
    reservable,
    priority,
    currency,
    min,
    max,
    sort,
    page,
    q,
  } = input;
  if (mode === "owners")
    return (
      !!q &&
      page === 1 &&
      (view === "lists" || view === "wishes") &&
      !owner &&
      !reservable &&
      !sort &&
      !priority &&
      !currency &&
      !min &&
      !max
    );
  if (mode === "count" && (!view || page !== 1)) return false;
  if (
    !view &&
    input.source === "favorites" &&
    (q || owner || reservable || sort)
  )
    return false;
  if (view === "people" && (owner || reservable)) return false;
  if (
    view !== "wishes" &&
    (priority ||
      currency ||
      min ||
      max ||
      (sort && sort !== "newest" && sort !== "title"))
  )
    return false;
  return !collectionFilters(input).error;
});
export type CollectionQuery = z.infer<typeof fields>;
export function collectionFilters(input: CollectionQuery) {
  const { view, page, q, ...rest } = input;
  return parseDiscoveryQuery({
    ...rest,
    view: view === "people" ? "users" : view,
    page: String(page),
    q: view === "people" ? q?.replace(/^@(?=.)/, "") : q,
  });
}

export function pairedCollectionPath(path: string) {
  if (
    !path.startsWith("/api/v1/collections?") ||
    path.length > 2048 ||
    path.includes("#")
  )
    return false;
  const params = new URLSearchParams(path.slice(path.indexOf("?") + 1));
  return (
    params.has("page") &&
    new Set(params.keys()).size === params.size &&
    collectionQuery.safeParse(Object.fromEntries(params)).success
  );
}
