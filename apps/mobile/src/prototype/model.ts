import { library, type Catalog } from "./library";
import { wishSchema } from "@/features/wish/service/schemas";

export const sampleUrl = "https://shop.example/coffee";
export type Photo = {
  source: "shop" | "library" | Catalog["wishes"][number]["art"];
  uri?: string;
  alt: string;
};
export type Draft = {
  title: string;
  externalUrl: string;
  description: string;
  price: string;
  currency: "EUR" | "USD" | "GBP";
  priority: string;
  hidden: boolean;
  photo?: Photo;
};
export const initialDraft: Draft = {
  title: "",
  externalUrl: "",
  description: "",
  price: "",
  currency: "EUR",
  priority: "",
  hidden: false,
};

export function changeUrl(draft: Draft, externalUrl: string): Draft {
  const changed = externalUrl.trim() !== draft.externalUrl.trim();
  return {
    ...draft,
    externalUrl,
    photo: changed && draft.photo?.source === "shop" ? undefined : draft.photo,
  };
}
export function suggestionAllowed(url: string) {
  return (
    !!url.trim() &&
    wishSchema.safeParse({ title: "Sample", externalUrl: url }).success
  );
}
export function validate(draft: Draft) {
  return wishSchema.safeParse(draft);
}
export type Wish = Draft & { id: number; list: string };
export function saveOnce(wishes: Wish[], wish: Wish) {
  return [wish, ...wishes.filter((item) => item.id !== wish.id)];
}

export type Reservation = "available" | "mine" | "unavailable";
export function confirmReservation(
  current: Reservation,
  verified: boolean,
  competing: boolean,
): Reservation {
  if (!verified || current !== "available") return current;
  return competing ? "unavailable" : "mine";
}
export type Invitation = {
  role: "member" | "admin";
  hidden: boolean;
  status: "draft" | "sent" | "revoked" | "joined";
};
export const invitation: Invitation = {
  role: "member",
  hidden: true,
  status: "draft",
};
export function accept(
  invite: Invitation,
  verified: boolean,
  revoked: boolean,
): Invitation {
  if (!verified || invite.status !== "sent") return invite;
  return { ...invite, status: revoked ? "revoked" : "joined" };
}
export const canRead = (invite: Invitation) =>
  invite.status === "joined" && (!invite.hidden || invite.role === "admin");

export type Plan =
  "free" | "paddle" | "promo" | "apple" | "ending" | "pending" | "other";
export type PlanEvent =
  | "purchase"
  | "cancel"
  | "delay"
  | "confirmed"
  | "stop"
  | "restore"
  | "switch"
  | "wrongAccount";
export function changePlan(plan: Plan, event: PlanEvent): Plan {
  switch (event) {
    case "purchase":
      return plan === "free" ? "apple" : plan;
    case "delay":
      return plan === "free" ? "pending" : plan;
    case "confirmed":
      return plan === "pending" ? "apple" : plan;
    case "stop":
      return plan === "apple" ? "ending" : plan;
    case "restore":
      return plan === "free" ? "apple" : plan;
    case "wrongAccount":
      return plan === "free" ? "other" : plan;
    case "switch":
      return plan === "other" ? "apple" : plan;
    case "cancel":
      return plan;
  }
}
export const tabs = ["mine", "browse", "favorites", "reservations"] as const;
export type Tab = (typeof tabs)[number];
export type Page =
  | Tab
  | "settings"
  | "access"
  | "share"
  | "profile"
  | "preferences"
  | "filters"
  | "copy"
  | "group"
  | "move"
  | "shareWish"
  | "guestShare"
  | "list"
  | "create"
  | "wish"
  | "editor"
  | "account"
  | "plan"
  | "store"
  | "manage"
  | "restore"
  | "deletion"
  | "public"
  | "reserve"
  | "login"
  | "verify"
  | "cancel"
  | "send"
  | "mail"
  | "invitation"
  | "joined"
  | "shared"
  | "permissions"
  | "privacy"
  | "shop"
  | "person"
  | "publicList"
  | "welcome";
export type Scenario =
  | "start"
  | "add"
  | "lost"
  | "noPhoto"
  | "reserve"
  | "race"
  | "guest"
  | "invite"
  | "revoke"
  | "free"
  | "paddle"
  | "promo"
  | "apple"
  | "pending"
  | "other"
  | "welcome";
export type Category = "lists" | "wishes" | "people";
export type Session = ReturnType<typeof library> & {
  scenario: Scenario;
  tab: Tab;
  stacks: Record<Tab, Page[]>;
  signed: boolean;
  wishes: Wish[];
  selected: number;
  listName: string;

  invite: Invitation;

  plan: Plan;

  categories: Record<"browse" | "favorites", Category>;
  includeShared: boolean;
  notice:
    | "copied"
    | "saved"
    | "canceled"
    | "reserved"
    | "created"
    | "declined"
    | "restored"
    | "refreshed"
    | null;
};
export const start = (scenario: Scenario): Session => {
  const data: Session = {
    scenario,
    tab: "mine",
    stacks: {
      mine: ["mine"],
      browse: ["browse"],
      favorites: ["favorites"],
      reservations: ["reservations"],
    },
    signed: true,
    wishes: [],
    selected: 0,
    listName: "",
    ...library(),
    invite: invitation,

    plan: "free",

    categories: { browse: "lists", favorites: "lists" },
    includeShared: false,
    notice: null,
  };
  switch (scenario) {
    case "add":
    case "lost":
    case "noPhoto":
      data.stacks.mine.push("list");
      break;
    case "reserve":
    case "race":
    case "guest":
    case "welcome":
      data.signed = false;
      data.tab = "browse";
      data.stacks.browse = [scenario === "welcome" ? "welcome" : "public"];
      break;
    case "invite":
    case "revoke":
      data.stacks.mine.push("send");
      break;
    case "paddle":
    case "promo":
    case "apple":
    case "free":
    case "other":
    case "pending":
      data.plan = scenario;
      data.stacks.mine.push("account", "plan");
      break;
  }
  return data;
};
// Opening a wish changes selected, but the list behind it keeps its position.
export function screenKey(s: Session) {
  const page = s.stacks[s.tab].at(-1);
  const detail =
    page === "list" ? s.listName : page === "wish" ? s.selected : "";
  return JSON.stringify([s.tab, page, detail]);
}

export function navigate(
  s: Session,
  to: Page | "back",
  replace = false,
): Session {
  const stack = s.stacks[s.tab];
  const next =
    to === "back"
      ? stack.slice(0, Math.max(1, stack.length - 1))
      : [...(replace ? stack.slice(0, -1) : stack), to];
  return { ...s, notice: null, stacks: { ...s.stacks, [s.tab]: next } };
}
export function selectTab(s: Session, tab: Tab, root = false): Session {
  const stacks = { ...s.stacks };
  const account = stacks[s.tab].indexOf("account");
  if (account > 0) stacks[s.tab] = stacks[s.tab].slice(0, account);
  if (root || tab === s.tab) stacks[tab] = [tab];
  return { ...s, stacks, tab, notice: null };
}

export function productLink(value: string) {
  if (!suggestionAllowed(value)) return null;
  const url = new URL(value);
  return {
    host: url.host,
    href: url.href,
    sample: /(^|\.)(example|invalid)\.?$/i.test(url.hostname),
  };
}

export function copyToLists(s: Session, source: Wish, destinations: string[]) {
  const first = Math.max(0, ...s.wishes.map((w) => w.id), ...s.removed) + 1;
  const copies = s.owned
    .filter((list) => list.id !== source.list && destinations.includes(list.id))
    .map((list, i) => ({
      ...source,
      id: first + i,
      list: list.id,
      photo: source.photo && { ...source.photo },
    }));
  return {
    wishes: [...copies, ...s.wishes],
    fulfilled: s.fulfilled.includes(source.id)
      ? [...s.fulfilled, ...copies.map((w) => w.id)]
      : s.fulfilled,
  };
}

export function reserveSample(
  s: Session,
  id: string,
  together: boolean,
  consent: boolean,
) {
  if (!s.signed || s.unavailable.includes(id) || (together && !consent))
    return {};
  if (
    !s.reserved.includes(id) &&
    confirmReservation(
      "available",
      s.signed,
      s.scenario === "race" && id === "flowers",
    ) === "unavailable"
  ) {
    return { unavailable: [...s.unavailable, id] };
  }
  return {
    reserved: [...new Set([...s.reserved, id])],
    groups: together
      ? { ...s.groups, [id]: s.groups[id] ?? { pending: [], joined: [] } }
      : s.groups,
    notice: "reserved" as const,
  };
}
export function releaseSample(s: Session, id: string) {
  const groups = { ...s.groups };
  delete groups[id];
  return {
    groups,
    reserved: s.reserved.filter((item) => item !== id),
    notice: "canceled" as const,
  };
}
