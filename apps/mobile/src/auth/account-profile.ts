import { Image, type ImageRef } from "expo-image";
import { useEffect, useState } from "react";
import type { Controller } from "../records/artwork";
import type { Profile } from "../records/profile";

type Card = { profile?: Profile | null; portrait?: ImageRef };
export type AccountSettings = {
  card: ReturnType<typeof useAccountProfile>;
  editProfile?: (profile: Profile) => void;
  editPassword?: () => void;
};

// The workspace is keyed by user. Share one read and decoded portrait only
// during this visit to Account, including Back from either settings page.
export function useAccountProfile(controller: Controller, active: boolean) {
  const [card, setCard] = useState<Card>({});
  const [revision, retry] = useState(0);
  useEffect(() => {
    if (!active) return;
    const task = new AbortController();
    const { signal } = task;
    function failed() {
      if (signal.aborted) return;
      task.abort();
      setCard((current) => (current.profile ? current : { profile: null }));
    }
    const timeout = setTimeout(failed, 15000);
    async function read() {
      const profile = await controller.profile(signal);
      if (signal.aborted) return;
      setCard({ profile });
      if (!profile.image) return;
      const uri = await controller.artwork(profile.image, 200, signal);
      if (signal.aborted) return;
      const portrait = await Image.loadAsync(uri);
      if (!signal.aborted) setCard({ profile, portrait });
    }
    void read()
      .catch(failed)
      .finally(() => clearTimeout(timeout));
    return () => {
      task.abort();
      clearTimeout(timeout);
      setCard({});
    };
  }, [active, controller, revision]);
  return { ...(active ? card : {}), retry: () => retry((n) => n + 1) };
}
