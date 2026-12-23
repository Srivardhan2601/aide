import { useEffect, useRef } from "react";
import { BallSpinner, Button, Card, EmptyState, Icon, Segmented, Toast, type IconName } from "../design/components";
import { useTheme, type ThemeChoice } from "../design/theme";
import { ApprovalsScreen } from "../features/approvals/ApprovalsScreen";
import { HomeHero, HomeScreen } from "../features/home/HomeScreen";
import { Pair } from "../features/phone/Pair";
import { PhoneScreen } from "../features/phone/PhoneScreen";
import { SettingsScreen } from "../features/settings/SettingsScreen";
import { SetupScreen } from "../features/setup/SetupScreen";
import { TasksScreen } from "../features/tasks/TasksScreen";
import { Link, usePath } from "./route";
import { SKIP_UNDO_MS, useAide } from "./useAide";

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: "/", label: "Home", icon: "home" },
  { to: "/approvals", label: "Approvals", icon: "chat" },
  { to: "/tasks", label: "Tasks", icon: "calendar" },
  { to: "/settings", label: "Settings", icon: "sliders" },
];

const PARTS: Record<string, string> = { "/setup": "Setup", "/phone": "Phone" }; // opened from Settings

export function App() {
  const path = usePath();
  const [theme, setTheme] = useTheme();
  const { data, offline, unpaired, notice, dismiss, refresh, actions } = useAide();
  const waiting = data?.pending.length ?? 0;
  const here = path in PARTS ? "/settings" : path;
  const tab = TABS.find((t) => t.to === here);
  const title = PARTS[path] ?? tab?.label ?? "Not found";

  // Moving to another screen: name it, and start screen readers and the keyboard at its top.
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    document.title = `${waiting ? `(${waiting}) ` : ""}${title} · Aide`;
  }, [title, waiting]);
  useEffect(() => {
    if (!first.current) main.current?.focus();
    first.current = false;
  }, [path]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(dismiss, SKIP_UNDO_MS);
    return () => clearTimeout(t);
  }, [notice, dismiss]);

  if (unpaired) return <Pair onPaired={() => void refresh()} />;

  return (
    <div className="app">
      <div className="top outfield">
        <div className="top-bar">
          <span className="brand">Aide</span>
          <Segmented<ThemeChoice> label="Theme" value={theme} onChange={setTheme}
            options={[{ value: "light", label: "Day" }, { value: "dark", label: "Night" }, { value: "system", label: "Auto" }]} />
        </div>
        {path === "/" && data && <HomeHero data={data} />}
      </div>

      <nav className="tabs" aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} className="tab" aria-current={t.to === here ? "page" : undefined}>
            <Icon name={t.icon} />
            {t.label}
            {t.to === "/approvals" && waiting > 0 && <span className="tab-count" aria-label={`${waiting} waiting`}>{waiting}</span>}
          </Link>
        ))}
      </nav>

      <main className="screen" ref={main} tabIndex={-1}>
        {offline && data && <p className="banner banner-bad" role="alert">{offline} Showing what it last knew.</p>}
        {!data && !offline && <div className="loading"><BallSpinner label="Loading…" /></div>}
        {!data && offline && (
          <Card>
            <EmptyState title="Aide isn't answering">{offline}</EmptyState>
            <div className="centered"><Button variant="primary" onClick={() => void refresh()}>Try again</Button></div>
          </Card>
        )}
        {data && path === "/" && <HomeScreen data={data} actions={actions} />}
        {data && path === "/approvals" && <ApprovalsScreen data={data} actions={actions} />}
        {data && path === "/tasks" && <TasksScreen actions={actions} />}
        {data && path === "/settings" && <SettingsScreen data={data} actions={actions} />}
        {data && path === "/setup" && <SetupScreen data={data} actions={actions} />}
        {data && path === "/phone" && <PhoneScreen actions={actions} />}
        {!tab && <Card><EmptyState title="Nothing here"><Link to="/">Go to Home</Link></EmptyState></Card>}
      </main>

      {notice && (
        <div className="notice" key={notice.id}>
          <Toast action={notice.undo && "Undo"} onAction={() => { notice.undo?.(); dismiss(); }}>{notice.text}</Toast>
        </div>
      )}
    </div>
  );
}
