import { useEffect, useState } from "react";

export const TABS = ["home", "approvals", "study", "tasks", "settings"] as const;
export type Route = (typeof TABS)[number] | "setup" | "phone" | "google" | "telegram" | "design";
const ROUTES: readonly string[] = [...TABS, "setup", "phone", "google", "telegram", "design"];

function read(): Route {
  const r = location.hash.replace(/^#\/?/, "");
  return (ROUTES.includes(r) ? r : "home") as Route;
}

/** Hash routes (#/approvals): they work when served by the Aide server and on reload, with no server setup. */
export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return [route, (r) => { location.hash = `/${r}`; }];
}
