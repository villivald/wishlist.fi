import { RequestError } from "../auth/api";
import type { Content, Destination } from "./load";
import { canRetry, type Change, type Handle, type Receipt } from "./changes";

export type SaveState =
  | { status: "ready"; error?: RequestError; kind?: Change["kind"] }
  | { status: "saving" | "checking" }
  | {
      status: "unknown";
      kind?: Change["kind"];
      retry: boolean;
      expired: boolean;
      retryAt: number;
      disconnected: boolean;
    }
  | { status: "saved"; receipt: Receipt; draftId?: string };

export function saves(
  origin: string,
  userId: string,
  client: {
    change: (
      input: Change,
      key: string,
      signal: AbortSignal,
    ) => Promise<Receipt>;
    lookup: (key: string, signal: AbortSignal) => Promise<Receipt>;
    records: (target: Destination, signal: AbortSignal) => Promise<Content>;
  },
  store: {
    load: (origin: string, userId: string) => Handle | null;
    save: (item: Handle) => void;
    clear: () => void;
  },
  newKey: () => string,
  initialRender: (state: SaveState) => void,
) {
  let render = initialRender;
  let pending: Handle | null = null;
  let draft: Change | undefined;
  let active: AbortController | undefined;
  let blocked = false;
  function reset(state: SaveState) {
    try {
      store.clear();
    } catch {
      // A stale receipt can only be looked up. Never repeat a confirmed write.
      if (state.status !== "saved")
        state = { status: "ready", error: new RequestError("storage") };
    }
    draft = undefined;
    pending = null;
    blocked = false;
    render(state);
  }
  function uncertain(error?: RequestError, retry = false) {
    const expired =
      !pending || !canRetry(pending) || error?.code === "stale_version";
    render({
      status: "unknown",
      kind: pending?.kind,
      expired,
      disconnected: error?.code === "connection",
      retry: retry && !!draft && !expired,
      retryAt: error?.retryAt ?? 0,
    });
  }
  async function attempt(write: boolean, again = false) {
    const item = pending;
    if (!item || active) return;
    if (!canRetry(item)) {
      uncertain();
      return;
    }
    const task = new AbortController();
    active = task;
    const timeout = setTimeout(() => task.abort(), 25000);
    render({ status: write ? "saving" : "checking" });
    try {
      const result =
        write && draft
          ? await client.change(draft, item.key, task.signal)
          : await client.lookup(item.key, task.signal);
      if (active !== task) return;
      if (result.kind !== item.kind)
        throw new RequestError("operation_conflict");
      reset({
        status: "saved",
        receipt: result,
        ...(item.draftId && { draftId: item.draftId }),
      });
    } catch (cause) {
      if (active !== task) return;
      const error =
        cause instanceof RequestError ? cause : new RequestError("connection");
      const ambiguous =
        error.code === "connection" || error.code === "server_error";
      if (write && ambiguous) {
        active = undefined;
        return attempt(false);
      }
      if (!write && error.code === "not_found" && draft) {
        // A missing receipt may still be in flight. Before offering another
        // reservation attempt, check both current views and the exact target.
        if (
          draft.kind === "reserve" ||
          draft.kind === "cancel" ||
          draft.kind === "revoke"
        ) {
          const { listId, wishId } = draft;
          try {
            const [detail, bookings] = await Promise.all([
              client.records({ kind: "wish", listId, wishId }, task.signal),
              client.records({ kind: "reservations", page: 1 }, task.signal),
            ]);
            if (active !== task) return;
            if (detail.kind !== "wish" || bookings.kind !== "reservations")
              throw new RequestError("connection");
            const status = detail.wish.reservation;
            const booking = bookings.collection.items.find(
              (r) => r.wish.id === wishId,
            );
            const allowed =
              draft.kind === "reserve"
                ? status.state === "available" && !booking
                : draft.kind === "revoke"
                  ? !!detail.wish.management &&
                    status.state === "reserved" &&
                    status.reservationId === draft.reservationId &&
                    !booking
                  : status.state === "mine" &&
                    status.reservationId === draft.reservationId &&
                    (!booking || booking.id === draft.reservationId);
            if (!allowed) {
              uncertain();
              return;
            }
          } catch (cause) {
            if (active === task)
              uncertain(
                cause instanceof RequestError
                  ? cause
                  : new RequestError("connection"),
              );
            return;
          }
        }
        if (!again) {
          uncertain(error, true);
          return;
        }
        active = undefined;
        return attempt(true, true);
      }
      if (
        error.code === "stale_version" ||
        error.code === "session_required" ||
        // A limit on a retry says nothing about the original request.
        (again && error.code === "rate_limited") ||
        (!write &&
          (ambiguous ||
            error.code === "not_found" ||
            error.code === "rate_limited"))
      ) {
        uncertain(error);
      } else reset({ status: "ready", error, kind: item.kind });
    } finally {
      clearTimeout(timeout);
      if (active === task) active = undefined;
    }
  }
  return {
    setListener(listener: typeof render) {
      render = listener;
    },
    restore() {
      try {
        pending = store.load(origin, userId);
      } catch {
        blocked = true;
        uncertain();
        return;
      }
      blocked = !!pending;
      if (pending) return attempt(false);
      render({ status: "ready" });
    },
    submit(input: Change, draftId?: string) {
      if (blocked || active) return;
      blocked = true;
      try {
        const item = {
          origin,
          userId,
          kind: input.kind,
          ...(input.kind === "wish" && draftId && { draftId }),
          key: newKey(),
          started: Date.now(),
        };
        store.save(item);
        pending = item;
        draft = input;
      } catch {
        blocked = false;
        render({ status: "ready", error: new RequestError("storage") });
        return;
      }
      return attempt(true);
    },
    retry: () => attempt(false, true),
    check: () => attempt(false),
    abandon() {
      if (!active) reset({ status: "ready" });
    },
    stop() {
      active?.abort();
      active = undefined;
      draft = undefined;
    },
  };
}
