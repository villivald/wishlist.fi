import { hashToken } from "@/utils/crypto";

// A reused public handle must never redirect an old report to another account.
export function profileReference(id: string, username: string) {
  return username + "_" + hashToken("report-profile:" + username + ":" + id);
}
