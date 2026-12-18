import type { z } from "zod";
import {
  appleExchangeRequest,
  type appleStartResponse,
} from "@/mobile-api/v1/contracts";
import { RequestError } from "./api";

export async function authorizeApple(
  flow: z.infer<typeof appleStartResponse>,
  signal: AbortSignal,
) {
  try {
    const apple = await import("expo-apple-authentication");
    if (signal.aborted) throw new RequestError("connection");
    const { state, identityToken, authorizationCode } = await apple.signInAsync(
      {
        requestedScopes: [apple.AppleAuthenticationScope.EMAIL],
        state: flow.state,
        nonce: flow.nonce,
      },
    );
    if (state !== flow.state) throw new RequestError("apple_failed");
    // Never use the client-supplied email or user identifier to select a user.
    return appleExchangeRequest.parse({
      state,
      identityToken,
      authorizationCode,
    });
  } catch (error) {
    if (signal.aborted) throw new RequestError("connection");
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ERR_REQUEST_CANCELED"
    )
      throw new RequestError("apple_canceled");
    throw new RequestError("apple_failed");
  }
}
