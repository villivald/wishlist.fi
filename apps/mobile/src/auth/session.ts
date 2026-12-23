import type { DeletionRequest } from "@/mobile-api/v1/deletion-contracts";
import type { Locale } from "@/i18n/config";
import type { Change } from "../records/changes";
import type { Artwork, ReadTarget } from "../records/load";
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
  let favoriteWrite: Promise<void> | undefined;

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
        } else if (
          action === "password" &&
          code !== "rate_limited" &&
          code !== "incorrect_password" &&
          code !== "invalid_request" &&
          code !== "storage"
        ) {
          // A lost response can mean the old session is already revoked.
          // Hide private screens and check the saved session before continuing.
          update({ status: "locked", notice: "password_uncertain" });
        } else if (
          state.status === "checking" ||
          code === "storage" ||
          code === "deletion_uncertain" ||
          code === "provider_uncertain"
        ) {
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
      path === "password-setup" ||
      path === "password";
    if (
      (path === "password-setup" || path === "password") &&
      !state.session?.user.emailVerified
    )
      return pending;
    if (authorized !== Boolean(token)) return pending;
    update({ ...state, busy: true, notice: undefined });
    return run(async (signal) => {
      const result = await api.submit(path, input, signal, token ?? undefined);
      if (signal.aborted) throw new RequestError("connection");
      if (path === "password") {
        if (
          !result?.user.emailVerified ||
          result.user.id !== state.session?.user.id ||
          result.token === token
        )
          throw new RequestError("connection");
        await save(result, signal, "password_changed");
        return;
      }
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
    notice?: Failure,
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
    update({ status: "signedIn", session, notice });
  }
  async function providerOptions<T>(
    request: (signal: AbortSignal, credential?: string) => Promise<T>,
    signal: AbortSignal,
  ) {
    return token
      ? authorizedRequest(signal, (key) => request(signal, key))
      : request(signal);
  }
  async function googleOptions(clientId: string, signal: AbortSignal) {
    const original = token;
    const options = await providerOptions(api.googleOptions, signal);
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
    const action = await providerOptions(api.appleOptions, signal);
    if (
      signal.aborted ||
      original !== token ||
      (action === "sign-in") !== !token
    )
      return "none";
    return action;
  }
  function providerLogin<Proof>(
    connect: boolean,
    authorize: (signal: AbortSignal, original?: string) => Promise<Proof>,
    exchange: (
      proof: Proof,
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
    const userId = state.session?.user.id;
    update({ ...state, busy: true, notice: undefined });
    return run(
      async (signal) => {
        const proof = await authorize(signal, original);
        if (signal.aborted) throw new RequestError("connection");
        // Only the exchange can rotate the session. A canceled chooser is safe
        // to retry, but a lost exchange reply must be reconciled first.
        const result = await exchange(proof, signal, original).catch(
          (error: unknown) => {
            if (
              connect &&
              (!(error instanceof RequestError) ||
                error.code === "connection" ||
                error.code === "server_error")
            )
              throw new RequestError("provider_uncertain");
            throw error;
          },
        );
        if (
          connect &&
          (signal.aborted ||
            token !== original ||
            !result?.user.emailVerified ||
            result.user.id !== userId ||
            result.token === original)
        )
          throw new RequestError("provider_uncertain");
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
        return authorizeGoogle(flow, clientId, signal);
      },
      api.googleExchange,
      600000,
    );
  }
  function apple(input: Parameters<typeof api.appleStart>[0]) {
    return providerLogin(
      input.intent === "connect",
      async (signal, original) => {
        const flow = await api.appleStart(input, signal, original);
        if (signal.aborted) throw new RequestError("connection");
        return authorizeApple(flow, signal);
      },
      api.appleExchange,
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
  function reflectUsername(username: string) {
    const { session } = state;
    if (
      state.status !== "signedIn" ||
      !session ||
      session.user.username === username
    )
      return;
    update({
      ...state,
      session: { ...session, user: { ...session.user, username } },
    });
  }
  function deleteAccount(
    input:
      | Exclude<DeletionRequest, { method: "apple" }>
      | {
          method: "apple";
          locale: Locale;
          impactToken: string;
          confirmation: "DELETE";
        },
  ) {
    const original = token;
    if (
      !original ||
      state.status !== "signedIn" ||
      !state.session?.user.emailVerified ||
      state.busy ||
      clearing
    )
      return pending;
    update({ ...state, busy: true, notice: undefined });
    return run(
      async (signal) => {
        let request: DeletionRequest;
        if (input.method === "apple") {
          const flow = await api.deletionApple(input.locale, original, signal);
          if (signal.aborted) throw new RequestError("connection");
          const proof = await authorizeApple(flow, signal);
          request = {
            method: "apple",
            impactToken: input.impactToken,
            confirmation: input.confirmation,
            ...proof,
          };
        } else request = input;
        if (signal.aborted || token !== original)
          throw new RequestError("connection");
        try {
          await api.deleteAccount(request, original, signal);
        } catch (error) {
          if (
            error instanceof RequestError &&
            error.code !== "connection" &&
            error.code !== "server_error"
          )
            throw error;
          throw new RequestError("deletion_uncertain");
        }
        token = null;
        try {
          await store.clear();
        } catch {
          throw new RequestError("storage");
        }
        update({ status: "signedOut", notice: "account_deleted" });
      },
      undefined,
      input.method === "apple" ? 300000 : 45000,
    );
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
    passwordAction: (signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.passwordAction(key, signal)),
    async emailLanguage(signal: AbortSignal, choice?: Locale) {
      const locale = await authorizedRequest(signal, async (key) => {
        if (!choice) return (await api.read(key, signal)).user.locale;
        await api.saveEmailLanguage(choice, key, signal);
        return choice;
      });
      const { session } = state;
      if (signal.aborted || state.status !== "signedIn" || !session)
        throw new RequestError("connection");
      if (session.user.locale !== locale)
        update({
          ...state,
          session: { ...session, user: { ...session.user, locale } },
        });
      return locale;
    },
    postingRules: (accept: boolean, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.postingRules(accept, key, signal)),
    blocks: (after: string | undefined, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.blocks(after, key, signal)),
    reviewWish: (
      address: Parameters<typeof api.reviewWish>[0],
      mode: Parameters<typeof api.reviewWish>[1],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.reviewWish(address, mode, key, signal),
      ),
    changeWish: (
      address: Parameters<typeof api.changeWish>[0],
      input: Parameters<typeof api.changeWish>[1],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.changeWish(address, input, key, signal),
      ),
    listSettings: (id: string, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.listSettings(id, key, signal)),
    changeSettings: (
      id: string,
      input: Parameters<typeof api.changeSettings>[1],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.changeSettings(id, input, key, signal),
      ),
    leaveList: (
      input: Parameters<typeof api.leaveList>[0],
      signal: AbortSignal,
    ) => authorizedRequest(signal, (key) => api.leaveList(input, key, signal)),
    links: (id: string, page: number, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.links(id, page, key, signal)),
    manageLinks: (
      id: string,
      input: Parameters<typeof api.manageLinks>[1],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.manageLinks(id, input, key, signal),
      ),
    card: (
      id: string,
      input: Parameters<typeof api.card>[1],
      signal: AbortSignal,
    ) => authorizedRequest(signal, (key) => api.card(id, input, key, signal)),
    deletionReview: (signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.deletionReview(key, signal)),
    deleteAccount,
    groupInbox: (page: number, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.groupInbox(page, key, signal)),
    group: (id: string, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.group(id, key, signal)),
    groupPeople: (id: string, query: string, signal: AbortSignal) =>
      authorizedRequest(signal, (key) =>
        api.groupPeople(id, query, key, signal),
      ),
    startGroup: (
      input: Parameters<typeof api.startGroup>[0],
      signal: AbortSignal,
    ) => authorizedRequest(signal, (key) => api.startGroup(input, key, signal)),
    changeGroup: (
      id: string,
      input: Parameters<typeof api.changeGroup>[1],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.changeGroup(id, input, key, signal),
      ),
    sharing: (
      id: string,
      members: number,
      pending: number,
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.sharing(id, members, pending, key, signal),
      ),
    manageSharing: (
      id: string,
      input: Parameters<typeof api.manageSharing>[1],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) =>
        api.manageSharing(id, input, key, signal),
      ),
    incoming: (page: number, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.incoming(page, key, signal)),
    invitation: (id: string, signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.invitation(id, key, signal)),
    join: (
      id: string,
      review: Parameters<typeof api.join>[1],
      signal: AbortSignal,
    ) => authorizedRequest(signal, (key) => api.join(id, review, key, signal)),
    favorite: (
      input: Parameters<typeof api.favorite>[0],
      signal: AbortSignal,
    ) => {
      const write = authorizedRequest(signal, (key) =>
        api.favorite(input, key, signal),
      );
      // Back or a quick tab switch must read the result of the pending tap.
      favoriteWrite = write.catch(() => {});
      return write;
    },
    changeBlock: (
      input: Parameters<typeof api.changeBlock>[0],
      signal: AbortSignal,
    ) =>
      authorizedRequest(signal, (key) => api.changeBlock(input, key, signal)),
    report: (input: Parameters<typeof api.report>[0], signal: AbortSignal) =>
      authorizedRequest(signal, (key) => api.report(input, key, signal)),
    async saveProfile(
      input: Parameters<typeof api.saveProfile>[0],
      signal: AbortSignal,
    ) {
      await authorizedRequest(signal, (key) =>
        api.saveProfile(input, key, signal),
      );
      if (!signal.aborted) reflectUsername(input.username);
    },
    async profile(signal: AbortSignal) {
      const latest = await authorizedRequest(signal, (key) =>
        api.profile(key, signal),
      );
      if (!signal.aborted) reflectUsername(latest.username);
      return latest;
    },
    records: (target: ReadTarget, signal: AbortSignal, locale?: Locale) =>
      authorizedRequest(signal, async (key) => {
        if (favoriteWrite) await favoriteWrite;
        return api.records(target, key, signal, locale);
      }),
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
