import { phoneTestWebsite } from "../records/test-links";
import {
  parseRecordLink,
  receiveLink,
  testWebsite,
  website,
} from "../records/links";

// Keep the prototype's own routes intact. In connected builds Expo Router
// stays on the root screen, including for URLs it does not recognize.
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}) {
  const origin = process.env.EXPO_PUBLIC_API_ORIGIN;
  if (!origin) return path;
  // A simulator can rehearse delivery without an Associated Domains profile.
  const rehearsal = "wishlist-dev://view/";
  const url =
    __DEV__ && origin === testWebsite && path.startsWith(rehearsal)
      ? `${testWebsite}/${path.slice(rehearsal.length)}`
      : path;
  const link = parseRecordLink(url, origin);
  const phone = phoneTestWebsite(origin);
  if (
    link ||
    url.startsWith(website(origin) + "/") ||
    (phone && url.startsWith(phone + "/"))
  )
    receiveLink(link);
  return initial ? "/" : null;
}
