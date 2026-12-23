import { useEffect, useState } from "react";

export const TABS = ["home", "approvals", "study", "tasks", "settings"] as const;
/** Screens reached from a tab, and which tab stays lit. */
export const PARENT = {
  setup: "settings", phone: "settings", google: "settings", telegram: "settings", people: "settings", activity: "settings", rules: "settings", backup: "settings",
  design: "settings", talk: "home", replies: "approvals", food: "home", search: "home",
} as const satisfies Record<string, (typeof TABS)[number]>;
export type Route = (typeof TABS)[number] | keyof typeof PARENT;
const ROUTES: readonly string[] = [...TABS, ...Object.keys(PARENT)];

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
