"use server";
import { getAuth } from "@/features/auth/actions/get-auth";
import type { BlockResult } from "../blocks";
import { changeBlock } from "../service/blocks";

export async function setBlock(fields: FormData): Promise<BlockResult> {
  const { user, session } = await getAuth();
  if (!session || !user?.emailVerified) return "unavailable";
  if (!(fields instanceof FormData)) return "unavailable";
  const input = Object.fromEntries(fields);
  if (Object.keys(input).length !== Array.from(fields.keys()).length)
    return "unavailable";
  const result = await changeBlock(user.id, session.id, input);
  return result === "invalid" || result === "expired" ? "unavailable" : result;
}
