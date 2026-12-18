import { useEffect, useState } from "react";
import { RequestError } from "../auth/api";
import type { Reader } from "./artwork";
import type { Content, Destination } from "./load";
export function useRecords(controller: Reader, target: Destination) {
  const [result, setResult] = useState<Content | "missing" | "offline">();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const task = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      timer = setTimeout(() => {
        task.abort();
        setResult("offline");
      }, 20000);
      try {
        const data = await controller.records(target, task.signal);
        if (task.signal.aborted) return;
        clearTimeout(timer);
        setResult(data);
        timer = setTimeout(load, 30000);
      } catch (error) {
        clearTimeout(timer);
        if (!task.signal.aborted)
          setResult(
            error instanceof RequestError && error.code === "not_found"
              ? "missing"
              : "offline",
          );
      }
    }
    void load();
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [controller, target, revision]);
  return {
    result,
    refresh: () => {
      setResult(undefined);
      setRevision((n) => n + 1);
    },
  };
}
