"use server";

import { notFound, redirect } from "next/navigation";
import { getAuth } from "@/features/auth/actions/get-auth";
import {
  lookupAccount,
  suspendAccount,
} from "@/features/moderation/service/admin";
import { decideReport } from "@/features/moderation/service/review";
import { isLocale } from "@/i18n/config";

export async function searchUsers(lang: string, fields: FormData) {
  const { session } = await getAuth();
  if (!session || !isLocale(lang) || !(fields instanceof FormData)) notFound();
  const result = await lookupAccount(session.id, {
    by: fields.get("by"),
    query: fields.get("query"),
  });
  if (!result) notFound();
  const query = new URLSearchParams({ view: "users" });
  if (result.id) query.set("user", result.id);
  else query.set("status", "missing");
  redirect(`/moderation/${lang}?${query}`);
}

export async function suspendUser(
  lang: string,
  id: string,
  username: string,
  receipt: string,
  fields: FormData,
) {
  const { session } = await getAuth();
  if (!session || !isLocale(lang) || !(fields instanceof FormData)) notFound();
  const result = await suspendAccount(session.id, {
    id,
    username,
    receipt,
    confirm: fields.get("confirm"),
    reason: fields.get("reason"),
  }).catch(() => "failed");
  if (result === "denied" || result === "invalid") notFound();
  const query = new URLSearchParams({ status: result });
  if (result === "saved") {
    query.set("history", "1");
    query.set("report", receipt);
  } else {
    query.set("view", "users");
    query.set("user", id);
  }
  redirect(`/moderation/${lang}?${query}`);
}

export async function resolveReport(lang: string, fields: FormData) {
  const { session } = await getAuth();
  if (!session || !isLocale(lang) || !(fields instanceof FormData)) notFound();
  const id = fields.get("id");
  const decision = fields.get("decision");
  const result = await decideReport(session.id, {
    id,
    decision,
    confirm: fields.get("confirm"),
  }).catch(() => "failed");
  if (result === "denied" || result === "invalid") notFound();
  const query = new URLSearchParams({ status: result });
  if (result !== "saved" && typeof id === "string") query.set("report", id);
  if (decision === "release") query.set("history", "1");
  redirect("/moderation/" + lang + "?" + query);
}
