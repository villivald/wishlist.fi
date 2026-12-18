import { withoutLocale } from "@/i18n/config";
import {
  accountPlanPath,
  browsePath,
  favoritesPath,
  listsPath,
  reservationsPath,
} from "@/paths";

// Match the original string before a URL parser can normalize dot segments.
export function recordPath(path: string) {
  const match =
    /^\/lists\/([a-zA-Z0-9_-]{1,128})(?:\/wishes\/([a-zA-Z0-9_-]{1,128}))?$/.exec(
      path,
    );
  if (!match || match[1] === "new" || match[2] === "new") return null;
  return { listId: match[1], wishId: match[2] };
}

// Only known viewing routes are valid login destinations. Reject encoded paths,
// protocol-relative URLs, backslashes, queries, and control characters.
export const safeReturnTo = (value: unknown) => {
  if (typeof value !== "string" || value !== value.trim()) {
    return listsPath;
  }

  const path = withoutLocale(value);
  return [
    browsePath,
    listsPath,
    reservationsPath,
    accountPlanPath,
    favoritesPath,
  ].includes(path) ||
    /^\/reservations\/[a-zA-Z0-9_-]{1,128}$/.test(path) ||
    /^\/invitations\/[a-zA-Z0-9_-]{1,128}$/.test(path) ||
    recordPath(path)
    ? value
    : listsPath;
};

export const authReturnPath = (path: string, destination: unknown) => {
  const returnTo = safeReturnTo(destination);
  return returnTo === listsPath
    ? path
    : `${path}?${new URLSearchParams({ returnTo })}`;
};
