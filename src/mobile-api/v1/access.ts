// Server settings only. Neither request headers nor the app select a mode.
type Access =
  | { mode: "off" | "test" }
  | { mode: "owner-read" | "owner-create" | "owner-daily"; ownerId: string };

export function mobileAccess(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Access {
  if (
    env.MOBILE_API_MODE === "test" &&
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    !env.VERCEL_TARGET_ENV &&
    /^postgresql:\/\/wishlist_test:[^@/?#]+@127\.0\.0\.1:55433\/wishlist_test\?schema=wishlist$/.test(
      env.DATABASE_URL ?? "",
    ) &&
    env.DIRECT_URL === env.DATABASE_URL
  )
    return { mode: "test" };

  const ownerId = env.MOBILE_API_OWNER_ID;
  if (
    (env.MOBILE_API_MODE === "owner-read" ||
      env.MOBILE_API_MODE === "owner-create" ||
      env.MOBILE_API_MODE === "owner-daily") &&
    env.VERCEL_ENV === "production" &&
    (!env.VERCEL_TARGET_ENV || env.VERCEL_TARGET_ENV === "production") &&
    env.APP_URL === "https://wishlist.fi" &&
    ownerId &&
    /^c[a-z0-9]{24}$/.test(ownerId)
  )
    return { mode: env.MOBILE_API_MODE, ownerId };

  return { mode: "off" };
}

export function acceptsDeviceUser(user: {
  id: string;
  emailVerified: boolean;
}) {
  const access = mobileAccess();
  return (
    access.mode === "test" ||
    ("ownerId" in access && user.emailVerified && user.id === access.ownerId)
  );
}
