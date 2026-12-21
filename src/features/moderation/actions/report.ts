"use server";

import { getAuth } from "@/features/auth/actions/get-auth";
import type { ReportResult } from "../report";
import { submitReport } from "../service/reports";

export async function sendReport(fields: FormData): Promise<ReportResult> {
  const { user, session } = await getAuth();
  if (!user?.emailVerified || !session) return "unavailable";
  if (!(fields instanceof FormData) || Array.from(fields.keys()).length !== 4)
    return "unavailable";
  const result = await submitReport(
    user.id,
    session.id,
    Object.fromEntries(fields),
  );
  return result === "expired" || result === "invalid" ? "unavailable" : result;
}
