// The public test site serves only static pages for these synthetic records.
// Requests for data still go to the paired Mac.
const list = "/lists/e2e-mobile-weekend";
export const phoneTestPaths = ["en", "fi"].flatMap((locale) => [
  `/${locale}${list}`,
  `/${locale}${list}/wishes/e2e-mobile-books`,
]);

export function phoneTestWebsite(origin: string) {
  const host = process.env.EXPO_PUBLIC_TEST_LINKS;
  if (
    host !== "wishlist-sessions-links-66.vercel.app" ||
    !/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.local:3019$/.test(origin)
  )
    return null;
  return `https://${host}`;
}
