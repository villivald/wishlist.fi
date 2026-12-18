import { describe, expect, it } from "vitest";
import {
  createdResponse,
  createListRequest,
  errorResponse,
  operationKey,
  pageQuery,
  pageResponse,
  reservationSummary,
  reserveRequest,
  sessionResponse,
  signInRequest,
  signInResponse,
} from "@/mobile-api/v1/contracts";
import { presentReservation, presentSession } from "@/mobile-api/v1/presenters";

describe("mobile API v1", () => {
  it("uses the web sign-in rules and rejects client identity and return paths", () => {
    const input = { email: "  User@Example.com ", password: "pass" };
    expect(signInRequest.parse(input).email).toBe("user@example.com");
    for (const extra of [
      { userId: "other" },
      { returnTo: "/lists" },
      { emailVerified: true },
    ]) {
      expect(signInRequest.safeParse({ ...input, ...extra }).success).toBe(
        false,
      );
    }
  });

  it("only sends the token at sign-in and keeps private session data off the wire", () => {
    const user = {
      id: "actor",
      username: "aino",
      email: "aino@example.com",
      emailVerified: false,
      locale: "fi",
    };
    const session = {
      id: "stored-hash",
      channel: "MOBILE" as const,
      userId: user.id,
      expiresAt: new Date("2027-01-03T00:00:00Z"),
      googleReauthenticatedAt: null,
    };
    const current = presentSession({ user, session });
    expect(current).toEqual({
      user: {
        id: "actor",
        username: "aino",
        emailVerified: false,
        locale: "fi",
      },
      expiresAt: "2027-01-03T00:00:00.000Z",
    });
    expect(presentSession({ user: null, session: null })).toBeNull();
    const issued = { ...current, token: "a".repeat(32) };
    expect(signInResponse.parse(issued)).toEqual(issued);
    expect(sessionResponse.safeParse(issued).success).toBe(false);
    expect(signInResponse.safeParse({ ...issued, user }).success).toBe(false);
  });

  it("requires explicit access and reservation settings", () => {
    const list = { title: " Kesä ", description: "" };
    expect(
      createListRequest.safeParse({ ...list, reservationsEnabled: true })
        .success,
    ).toBe(false);
    expect(
      createListRequest.safeParse({ ...list, access: "PUBLIC" }).success,
    ).toBe(false);
    const input = { ...list, access: "HIDDEN", reservationsEnabled: false };
    expect(createListRequest.parse(input).title).toBe("Kesä");
    expect(
      createListRequest.safeParse({ ...input, ownerId: "other" }).success,
    ).toBe(false);
  });

  it("bounds requests and distinguishes stale pages from an empty collection", () => {
    expect(pageQuery.parse(undefined)).toBe(1);
    expect(pageQuery.parse("10000")).toBe(10000);
    for (const input of ["", "0", "-1", "1.5", "1e2", "10001"])
      expect(pageQuery.safeParse(input).success).toBe(false);
    const result = { page: 2, totalPages: 1, items: [], hasNextPage: false };
    const schema = pageResponse(createdResponse);
    expect(schema.parse(result)).toEqual(result);
    expect(
      schema.safeParse({ ...result, items: Array(25).fill({ id: "item" }) })
        .success,
    ).toBe(false);
  });

  it("keeps individual reservations separate from group and management requests", () => {
    expect(operationKey.parse(crypto.randomUUID())).toBeDefined();
    expect(operationKey.safeParse("wish-1").success).toBe(false);
    expect(reserveRequest.parse({})).toEqual({});
    for (const extra of [
      { userId: "other" },
      { groupEnabled: true },
      { canManage: true },
    ]) {
      expect(reserveRequest.safeParse(extra).success).toBe(false);
    }
    expect(
      createdResponse.safeParse({ id: "res", emailId: "mail" }).success,
    ).toBe(false);
    expect(
      errorResponse.safeParse({
        error: { code: "unavailable", reason: "reserved by Aino" },
      }).success,
    ).toBe(false);
  });

  const reserved = {
    isReserved: true,
    canReserve: false,
    canManage: false,
    isReservedByYou: false,
    isGroupReservation: false,
    reservationId: "res",
  };
  it("withholds reserved details from unrelated readers and omits group information for managers", () => {
    expect(presentReservation(null)).toBeNull();
    expect(presentReservation(reserved)).toBeNull();
    expect(
      presentReservation({
        ...reserved,
        canManage: true,
        isGroupReservation: true,
      }),
    ).toEqual({ state: "reserved", reservationId: "res" });
    expect(
      reservationSummary.safeParse({
        state: "reserved",
        reservationId: "res",
        participants: [],
      }).success,
    ).toBe(false);
  });

  it("prioritizes personal participation even for an owner", () => {
    const own = { ...reserved, canManage: true, isReservedByYou: true };
    expect(presentReservation(own)).toEqual({
      state: "mine",
      reservationId: "res",
    });
    expect(
      presentReservation({
        ...own,
        canManage: false,
        isGroupReservation: true,
      }),
    ).toEqual({ state: "group", reservationId: "res" });
    const free = { ...reserved, isReserved: false, reservationId: null };
    expect(presentReservation(free)).toEqual({ state: "disabled" });
    expect(presentReservation({ ...free, canReserve: true })).toEqual({
      state: "available",
    });
  });
});
