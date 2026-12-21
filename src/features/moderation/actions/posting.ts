"use server";
import { getAuth } from "@/features/auth/actions/get-auth";
import { acceptRules } from "../service/posting";
export async function agreeToRules(input: unknown) {
  const { user, session } = await getAuth();
  if (!session || !user?.emailVerified) return false;
  return acceptRules(user.id, session.id, "WEB", input);
}
