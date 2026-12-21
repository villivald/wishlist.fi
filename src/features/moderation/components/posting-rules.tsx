import type { ReactNode } from "react";
import { hasAccepted } from "../service/posting";
import { PostingNotice } from "./posting-notice";

export async function PostingRules({
  userId,
  children = null,
}: {
  userId: string;
  children?: ReactNode;
}) {
  if (await hasAccepted(userId)) return children;
  return <PostingNotice />;
}
