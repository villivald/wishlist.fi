import type { Category } from "@/mobile-api/v1/records";
import type { Tab } from "../prototype/model";
import type { CollectionTarget, Destination } from "./load";
import type { RecordTarget } from "./links";

export type AccountSection =
  "profile" | "preferences" | "blocks" | "help" | "deletion";
export type Review = { kind: "review"; listId: string; wishId: string } & (
  | { action: "reserve"; together?: boolean }
  | { action: "convert"; reservationId: string }
  | { action: "cancel" | "privacy" | "revoke"; reservationId: string }
);
export type Page =
  | Destination
  | { kind: "account"; section?: AccountSection }
  | { kind: "home" }
  | Review;
export type PublicTarget =
  Extract<Destination, { kind: "browse" | "person" }> | RecordTarget;
type History = { selected: Tab; stacks: Record<Tab, Page[]> };
export function start(
  first?: PublicTarget | "visitor",
  shared = false,
): History {
  const guest = first === "visitor";
  const target = guest ? undefined : first;
  const browse = target?.kind === "browse" || target?.kind === "person";
  return {
    selected: browse ? "browse" : "mine",
    stacks: {
      mine: guest
        ? [{ kind: "home" }]
        : [
            { kind: "lists", page: 1, ...(shared && { shared }) },
            ...(target && !browse ? [target] : []),
          ],
      browse:
        target?.kind === "person"
          ? [{ kind: "browse", page: 1, view: "people" }, target]
          : target?.kind === "browse"
            ? [target]
            : [{ kind: "browse", page: 1, view: "lists" }],
      favorites: [{ kind: "favorites", page: 1 }],
      reservations: [{ kind: "reservations", page: 1 }],
    },
  };
}

// A tap and an interactive turn must request the same page and filters.
export function categoryTarget(
  current: CollectionTarget,
  view: Category,
): CollectionTarget {
  return {
    kind: current.kind,
    view,
    page: 1,
    ...(current.q && { q: current.q }),
    ...(view !== "people" && {
      owner: current.owner,
      reservable: current.reservable,
    }),
  };
}

type Action =
  | { type: "turn"; from: CollectionTarget; target: CollectionTarget }
  | { type: "select"; tab: Tab; root?: boolean }
  | { type: "open"; target: Page }
  | { type: "arrive" | "saved"; target: RecordTarget }
  | { type: "view"; view: Category }
  | { type: "search"; target: CollectionTarget }
  | { type: "page"; page: number; view?: Category }
  | { type: "back"; from: Page }
  | { type: "shared"; value: boolean }
  | { type: "afterWish"; wishId: string; target: RecordTarget }
  | { type: "reset"; shared?: boolean };

// Keep addresses, never responses, credentials or form fields.
export function navigate(state: History, action: Action): History {
  const { selected, stacks } = state;
  const stack = stacks[selected];
  const current = stack[stack.length - 1];
  const prior = stack[stack.length - 2];
  const replace = (pages: Page[]) => ({
    ...state,
    stacks: { ...stacks, [selected]: pages },
  });
  const parent = stack.slice(0, -1);
  switch (action.type) {
    case "afterWish": {
      // Remove stale links to the old parent from every tab, including reviews.
      const next = { ...stacks };
      for (const tab of Object.keys(next) as Tab[]) {
        next[tab] = next[tab].filter(
          (page) => !("wishId" in page && page.wishId === action.wishId),
        );
      }
      const updated = { selected, stacks: next };
      const root = next[selected].at(-1);
      const target = action.target;
      if (
        target.kind === "list" &&
        root?.kind === "list" &&
        root.listId === target.listId
      )
        return updated;
      if (
        target.kind === "wish" &&
        (root?.kind !== "list" || root.listId !== target.listId)
      ) {
        next[selected] = [
          ...next[selected],
          { kind: "list", listId: target.listId, page: 1 },
        ];
      }
      next[selected] = [...next[selected], target];
      return updated;
    }
    case "reset":
      return start(undefined, action.shared);
    case "shared":
      return current.kind === "lists"
        ? replace([{ kind: "lists", shared: action.value, page: 1 }])
        : state;
    case "select": {
      const tab = action.tab;
      const next = { ...stacks };
      if (current.kind === "account" || current.kind === "review") {
        next[selected] = stack.filter(
          (page) => page.kind !== "account" && page.kind !== "review",
        );
      }
      if (tab === selected || action.root) next[tab] = [stacks[tab][0]];
      return { selected: tab, stacks: next };
    }
    case "back":
      // A late native dismissal must not pop a newer screen.
      return prior && action.from === current ? replace(parent) : state;
    case "page":
      if (current.kind === "browse" || current.kind === "favorites")
        return replace([
          ...parent,
          { ...current, page: action.page, view: action.view ?? current.view },
        ]);
      return "page" in current
        ? replace([...parent, { ...current, page: action.page }])
        : state;
    case "search":
      return current.kind === action.target.kind
        ? replace([...parent, { ...action.target, page: 1 }])
        : state;
    case "turn":
      return current === action.from
        ? replace([...parent, action.target])
        : state;
    case "view":
      if (current.kind !== "browse" && current.kind !== "favorites")
        return state;
      if (current.view === action.view && current.page === 1) return state;
      if (current.view === action.view)
        return replace([...parent, { ...current, page: 1 }]);
      return replace([...parent, categoryTarget(current, action.view)]);
    case "open":
    case "arrive":
    case "saved": {
      const target = action.target;
      if (
        action.type === "arrive" &&
        (current.kind === "account" || current.kind === "review")
      ) {
        return navigate(
          replace(
            stack.filter(
              (page) => page.kind !== "account" && page.kind !== "review",
            ),
          ),
          action,
        );
      }
      if (action.type === "saved" && current.kind === "review") {
        if (prior?.kind === "reservations") return replace(parent);
        return navigate(replace(parent), action);
      }
      if (
        target.kind === "account" &&
        current.kind === "account" &&
        target.section === current.section
      )
        return state;
      if (
        target.kind === "person" &&
        prior?.kind === "person" &&
        prior.username === target.username
      )
        return replace(parent);
      if (
        target.kind === "list" &&
        prior?.kind === "list" &&
        prior.listId === target.listId
      )
        return replace(
          target.previewLocale ? [...parent.slice(0, -1), target] : parent,
        );
      if (
        (target.kind === "wish" &&
          current.kind === "wish" &&
          current.wishId === target.wishId &&
          current.listId === target.listId) ||
        (target.kind === "list" &&
          current.kind === "list" &&
          current.listId === target.listId)
      )
        return replace([...parent, target]);
      if (target.kind === "home" && stack[0].kind === "home")
        return replace([stack[0]]);
      if (target.kind === current.kind && target.kind === "home") return state;
      return replace([...stack, target]);
    }
  }
}
