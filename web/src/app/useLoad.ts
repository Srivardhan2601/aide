import { useCallback, useEffect, useRef, useState } from "react";

/** Load data for a screen: { data, error, loading, reload }. Ignores answers that arrive after unmount.
    `live`: load again when you come back to the app (a phone keeps it open in the background for hours). */
export function useLoad<T>(load: () => Promise<T>, live = false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fn = useRef(load);
  fn.current = load;
  const alive = useRef(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fn.current();
      if (alive.current) { setData(d); setError(null); }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void reload();
    return () => { alive.current = false; };
  }, [reload]);
  useEffect(() => {
    if (!live) return;
    const on = () => { if (document.visibilityState === "visible") void reload(); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [live, reload]);
  return { data, setData, error, loading, reload };
}
