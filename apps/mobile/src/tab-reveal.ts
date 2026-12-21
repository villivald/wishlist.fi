// A handoff belongs to one tab visit. Photos register during layout,
// before the screen reports its first result (including empty or error).
export function tabReveal(show: () => void) {
  const waiting = new Set<string>();
  let loaded = false;
  let finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    show();
  }
  function check() {
    if (loaded && !waiting.size) finish();
  }
  function displayed(id: string) {
    waiting.delete(id);
    check();
  }
  return {
    finish,
    track(id: string) {
      if (!loaded && !finished && waiting.size < 6) waiting.add(id);
      return () => displayed(id);
    },
    displayed,
    content() {
      loaded = true;
      check();
    },
  };
}
