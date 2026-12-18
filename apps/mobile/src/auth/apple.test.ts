import { expect, it, vi } from "vitest";
import { authorizeApple } from "./apple";

const prompt = vi.hoisted(() => vi.fn());
vi.mock("expo-apple-authentication", () => ({
  AppleAuthenticationScope: { EMAIL: 0 },
  signInAsync: prompt,
}));

const flow = { state: "s".repeat(43), nonce: "n".repeat(43) };
const proof = {
  state: flow.state,
  identityToken: "signed",
  authorizationCode: "code",
};
const { signal } = new AbortController();

it("requests only email and forwards only the bound Apple proof", async () => {
  prompt.mockResolvedValueOnce({
    ...proof,
    user: "ignored",
    email: "ignored@example.test",
  });
  expect(await authorizeApple(flow, signal)).toEqual(proof);
  expect(prompt).toHaveBeenCalledWith({ ...flow, requestedScopes: [0] });
});

it("distinguishes cancellation from a mismatched or incomplete Apple proof", async () => {
  prompt
    .mockRejectedValueOnce({ code: "ERR_REQUEST_CANCELED" })
    .mockResolvedValueOnce({ ...proof, state: "x".repeat(43) })
    .mockResolvedValueOnce({ ...proof, authorizationCode: null });
  await expect(authorizeApple(flow, signal)).rejects.toMatchObject({
    code: "apple_canceled",
  });
  for (let i = 0; i < 2; i++)
    await expect(authorizeApple(flow, signal)).rejects.toMatchObject({
      code: "apple_failed",
    });
});
