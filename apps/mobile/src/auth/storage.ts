import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { handle, type Handle } from "../records/changes";
import { RequestError } from "./api";

const key = "wishlist.device.v1";
const options = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

// Only a lookup handle survives process death. It cannot authorize a request.
export function pendingSave() {
  const file = new File(Paths.cache, "wishlist-pending-change");
  return {
    load(origin: string, userId: string) {
      if (!file.exists) return null;
      const item = handle.parse(JSON.parse(file.textSync()));
      return item.origin === origin && item.userId === userId ? item : null;
    },
    save(item: Handle) {
      file.write(JSON.stringify(handle.parse(item)));
    },
    clear() {
      if (file.exists) file.delete();
    },
  };
}

// Caches are installation-local and excluded from backup. Eviction signs us out.
// Remove the marker first so even interrupted sign-out cannot restore the token.
export function credentials(origin: string) {
  const marker = new File(Paths.cache, "wishlist-session-origin");
  async function clear() {
    try {
      if (marker.exists) marker.delete();
      pendingSave().clear();
    } finally {
      await SecureStore.deleteItemAsync(key, options);
    }
  }
  return {
    clear,
    async load() {
      try {
        if (marker.exists && marker.textSync() === origin) {
          const token = await SecureStore.getItemAsync(key, options);
          if (token && /^[a-z2-7]{32}$/.test(token)) return token;
        }
        await clear();
        return null;
      } catch {
        throw new RequestError("storage");
      }
    },
    async save(token: string) {
      try {
        if (marker.exists) marker.delete();
        await SecureStore.setItemAsync(key, token, options);
        marker.write(origin);
      } catch {
        throw new RequestError("storage");
      }
    },
  };
}
