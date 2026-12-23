import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../api/client";

/** Data only one screen needs: loaded when it opens, and again on `reload`. `load` must be a stable function. */
export function useLoad<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setValue(await load());
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load this.");
    }
  }, [load]);
  useEffect(() => void reload(), [reload]);
  return { value, error, reload };
}
