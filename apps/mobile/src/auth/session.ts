import type { Change } from "../records/changes";
import type { Artwork, Destination } from "../records/load";
import {
  RequestError,
  type Action,
  type createApi,
  type Failure,
  type Session,
} from "./api";
import { authorizeGoogle } from "./google";
import { authorizeApple } from "./apple";
import type { credentials } from "./storage";

export type State = {
  status: "checking" | "signedOut" | "signedIn" | "locked" | "signingOut";
  session?: Session;
  busy?: boolean;
  notice?: Failure;
  retryAt?: number;
  limitedAction?: Action;
};

// Only the controller owns the bearer credential. Screens receive public fields.
// Serialize Keychain changes and ignore results from superseded requests.
export function deviceSession(
  api: ReturnType<typeof createApi>,
  store: ReturnType<typeof credentials>,
  render: (state: State) => void,
) {
  let state: State = { status: "checking" };
  let token: string | null = null;
  let active: AbortController | undefined;
  let pending = Promise.resolve();
  let clearing = false;

  function update(next: State) {
    state = next;
    render(next);
  }
  function run(
    work: (signal: AbortSignal) => Promise<void>,
    action?: Action,
    timeout = 20000,
  ) {
    active?.abort();
    const controller = new AbortController();
    active = controller;
    pending = pending.then(async () => {
      if (controller.signal.aborted) return;
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        await work(controller.signal);
      } catch (error) {
        if (active !== controller) return;
        const { code, retryAt } =
          error instanceof RequestError
            ? error
            : new RequestError("connection");
        if (code === "session_required") {
          token = null;
          try {
            await store.clear();
          } catch {
            update({ status: "locked", notice: "storage" });
            return;
          }
          update({ status: "signedOut", notice: code });
        } else if (state.status === "checking" || code === "storage") {
          update({ status: "locked", notice: code });
        } else {
          update({
            ...state,
            busy: false,
            notice: code,
            retryAt,
            limitedAction: retryAt ? action : undefined,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    });
    return pending;
  }
  function restore() {
    if (clearing) return pending;
    update({ status: "checking" });
    return run(async (signal) => {
      token = await store.load();
      const session = token ? await api.read(token, signal) : undefined;
      if (signal.aborted) throw new RequestError("connection");
      update(
        session ? { status: "signedIn", session } : { status: "signedOut" },
      );
    });
  }
  function suspend() {
    if (clearing || (state.status === "signedOut" && !state.busy)) return;
    active?.abort();
    active = undefined;
    update({ status: "checking" });
  }
  function submit(path: Action, input: unknown) {
    if (
      state.busy ||
      (state.limitedAction === path && (state.retryAt ?? 0) > Date.now()) ||
      (state.status !== "signedIn" && state.status !== "signedOut")
    )
      return pending;
    const authorized =
      path === "verification" ||
      path === "verification/resend" ||
      path === "password-setup";
    if (path === "password-setup" && !state.session?.user.emailVerified)
      return pending;
    if (authorized !== Boolean(token)) return pending;
    update({ ...state, busy: true, notice: undefined });
    return run(async (signal) => {
      const result = await api.submit(path, input, signal, token ?? undefined);
      if (signal.aborted) throw new RequestError("connection");
      if (!result) {
        update({
          ...state,
          busy: false,
          notice:
            path === "recovery" || path === "password-setup" ? path : "sent",
          ...(path === "verification/resend" || path === "password-setup"
            ? { limitedAction: path, retryAt: Date.now() + 60000 }
            : {}),
        });
        return;
      }
      await save(result, signal);
    }, path);
  }
  async function save(
    result: Session & { token: string },
    signal: AbortSignal,
  ) {
    const { token: issued, ...session } = result;
    token = issued;
    try {
      await store.save(issued);
    } catch {
      await api.revoke(issued, signal).catch(() => undefined);
      throw new RequestError("storage");
    }
    if (signal.aborted) throw new RequestError("storage");
    update({ status: "signedIn", session });
  }
  async function googleOptions(clientId: string, signal: AbortSignal) {
    const original = token;
    const options = await api
      .googleOptions(signal, original ?? undefined)
      .catch((error: unknown) => {
        if (
          error instanceof RequestError &&
          error.code === "session_required" &&
          original &&
          token === original &&
          !signal.aborted &&
          !state.busy
        )
          void restore();
        throw error;
      });
    if (
      signal.aborted ||
      token !== original ||
      options.clientId !== clientId ||
      !!options.account !== !!token
    )
      return null;
    return options;
  }
  async function appleOptions(signal: AbortSignal) {
    const original = token;
    const action = await api.appleOptions(signal, original ?? undefined);
    if (
      signal.aborted ||
      original !== token ||
      (action === "sign-in") !== !token
    )
      return "none";
    return action;
  }
  function providerLogin(
    connect: boolean,
    authorize: (
      signal: AbortSignal,
      original?: string,
    ) => Promise<Session & { token: string }>,
    timeout: number,
  ) {
    if (
      state.busy ||
      (connect
        ? state.status !== "signedIn" || !state.session?.user.emailVerified
        : state.status !== "signedOut") ||
      connect !== Boolean(token)
    )
      return pending;
    const original = token ?? undefined;
    update({ ...state, busy: true, notice: undefined });
    return run(
      async (signal) => {
        const result = await authorize(signal, original);
        if (signal.aborted) throw new RequestError("connection");
        await save(result, signal);
      },
      undefined,
      timeout,
    );
  }
  function google(
    clientId: string,
    input: Parameters<typeof api.googleStart>[0],
  ) {
    return providerLogin(
      input.intent !== "sign-in",
      async (signal, original) => {
        const flow = await api.googleStart(input, signal, original);
        if (signal.aborted) throw new RequestError("connection");
        const proof = await authorizeGoogle(flow, clientId, signal);
        if (signal.aborted) throw new RequestError("connection");
        return api.googleExchange(proof, signal, original);
      },
      600000,
    );
  }
  function apple(input: Parameters<typeof api.appleStart>[0]) {
    return providerLogin(
      input.intent === "connect",
      async (signal, original) => {
        const flow = await api.appleStart(input, signal, original);
        if (signal.aborted) throw new RequestError("connection");
        const proof = await authorizeApple(flow, signal);
        if (signal.aborted) throw new RequestError("connection");
        return api.appleExchange(proof, signal, original);
      },
      300000,
    );
  }
  async function authorizedRequest<T>(
    signal: AbortSignal,
    load: (credential: string) => Promise<T>,
  ) {
    const original = token;
    if (
      signal.aborted ||
      !original ||
      state.status !== "signedIn" ||
      !state.session?.user.emailVerified
    )
      throw new RequestError("session_required");
    try {
      const data = await load(original);
      if (signal.aborted || token !== original || state.status !== "signedIn")
        throw new RequestError("connection");
      return data;
    } catch (error) {
      if (
        !signal.aborted &&
        original === token &&
        state.status === "signedIn" &&
        error instanceof RequestError &&
        (error.code === "session_required" ||
          error.code === "verification_required")
      )
        void restore();
      throw error;
    }
  }
  function signOut() {
    if (clearing) return pending;
    clearing = true;
    update({ status: "signingOut" });
    return run(async (signal) => {
      const previous = token;
      token = null;
      let notice: Failure | undefined;
      try {
        await store.clear();
      } catch {
        notice = "storage";
      }
      if (previous) {
        try {
          await api.revoke(previous, signal);
        } catch (error) {
          if (!(
            error instanceof RequestError && error.code === "session_required"
          ))
            notice ??= "local_only";
        }
      }
      clearing = false;
      update({ status: notice === "storage" ? "locked" : "signedOut", notice });
    });
  }
  return {
    restore,
    resume: () =>
      state.status === "signedOut" || state.busy ? pending : restore(),
    change: (input: Change, key: string, signal: AbortSignal) =>
      authorizedRequest(signal, (token) =>
        api.change(input, key, token, signal),
      ),
    lookup: (key: string, signal: AbortSignal) =>
      authorizedRequest(signal, (token) => api.lookup(key, token, signal)),
    suggest: (listId: string, url: string, signal: AbortSignal) =>
      authorizedRequest(signal, (token) =>
        api.suggest(listId, url, token, signal),
      ),
    records: (target: Destination, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.records(target, key, signal)),
    artwork: (source: Artwork, size: number, signal: AbortSignal) =>
      authorizedRequest(signal, (key) =>
        api.artwork(source, size, key, signal),
      ),
    googleOptions,
    google,
    appleOptions,
    apple,
    suspend,
    signOut,
    submit,
    resetNotice: () => update({ ...state, notice: undefined }),
  };
}
