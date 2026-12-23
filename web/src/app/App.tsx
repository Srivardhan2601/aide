import { useEffect, useState } from "react";
import { DesignPage } from "../design/DesignPage";
import { Icon, type IconName } from "../design/components";
import { useTheme } from "../design/theme";
import { Activity } from "../features/activity/Activity";
import { Backup } from "../features/backup/Backup";
import { Food } from "../features/food/Food";
import { People } from "../features/people/People";
import { Rules } from "../features/rules/Rules";
import { Search } from "../features/search/Search";
import { Talk } from "../features/talk/Talk";
import { Approvals } from "../features/approvals/Approvals";
import { Google } from "../features/google/Google";
import { Home } from "../features/home/Home";
import { Pair } from "../features/phone/Pair";
import { Phone } from "../features/phone/Phone";
import { Settings } from "../features/settings/Settings";
import { Setup } from "../features/setup/Setup";
import { Study } from "../features/study/Study";
import { Telegram } from "../features/telegram/Telegram";
import { Tasks } from "../features/tasks/Tasks";
import { api, NEEDS_PAIRING } from "./api";
import { PARENT, TABS, useRoute, type Route } from "./router";

const TAB_INFO: Record<(typeof TABS)[number], { label: string; icon: IconName }> = {
  home: { label: "Home", icon: "home" },
  approvals: { label: "Approvals", icon: "send" },
  study: { label: "Study", icon: "book" },
  tasks: { label: "Tasks", icon: "list" },
  settings: { label: "Settings", icon: "gear" },
};

export function App() {
  const [route, go] = useRoute();
  // The design page manages its own theme switch, so the app shell (and its theme hook) steps aside.
  if (route === "design") {
    return (
      <>
        <DesignPage />
        <div className="center design-back"><a href="#/settings">Back to Aide</a></div>
      </>
    );
  }
  return <Shell route={route} go={go} />;
}

function Shell({ route, go }: { route: Exclude<Route, "design">; go: (r: Route) => void }) {
  const [theme, setTheme] = useTheme();
  const [undoSeconds, setUndoSeconds] = useState(5);
  const [pending, setPending] = useState(0);
  const [needsPairing, setNeedsPairing] = useState(false);
  useEffect(() => {
    const on = () => setNeedsPairing(true);
    addEventListener(NEEDS_PAIRING, on);
    return () => removeEventListener(NEEDS_PAIRING, on);
  }, []);
  useEffect(() => { api.health().then((h) => setUndoSeconds(h.undoSeconds)).catch(() => {}); }, [needsPairing]);
  useEffect(() => {
    // The badge on Approvals: refreshed on every screen change and every 30 seconds.
    let alive = true;
    const tick = () => api.stats().then((s) => alive && setPending(s.pending)).catch(() => {});
    tick();
    const t = setInterval(tick, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [route]);
  useEffect(() => { window.scrollTo(0, 0); }, [route]);

  if (needsPairing) return <Pair onPaired={() => setNeedsPairing(false)} />;
  const tab = route in PARENT ? PARENT[route as keyof typeof PARENT] : route;
  return (
    <div className="app">
      <div className="outfield-band" aria-hidden="true" />
      <main className="app-main">
        {route === "home" && <Home go={go} />}
        {route === "approvals" && <Approvals undoSeconds={undoSeconds} />}
        {route === "study" && <Study />}
        {route === "tasks" && <Tasks />}
        {route === "settings" && <Settings theme={theme} setTheme={setTheme} go={go} />}
        {route === "telegram" && <Telegram back={() => go("settings")} />}
        {route === "food" && <Food />}
        {route === "people" && <People />}
        {route === "activity" && <Activity />}
        {route === "rules" && <Rules />}
        {route === "backup" && <Backup />}
        {route === "search" && <Search />}
        {(route === "talk" || route === "replies") && <Talk key={route} undoSeconds={undoSeconds} startWithReplies={route === "replies"} />}
        {route === "google" && <Google back={() => go("settings")} />}
        {route === "phone" && <Phone back={() => go("settings")} />}
        {route === "setup" && <Setup back={() => go("settings")} />}
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <a key={t} href={`#/${t}`} className="tab" aria-current={tab === t ? "page" : undefined}>
            <span className="tab-icon">
              <Icon name={TAB_INFO[t].icon} />
              {t === "approvals" && pending > 0 && <span className="tab-badge" aria-label={`${pending} waiting`}>{pending}</span>}
            </span>
            <span className="tab-label">{TAB_INFO[t].label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
