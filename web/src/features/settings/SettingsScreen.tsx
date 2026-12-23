import type { ReactNode } from "react";
import { Link } from "../../app/route";
import type { Actions, Data } from "../../app/useAide";
import { Card, ListRow } from "../../design/components";
import { Notifications } from "../phone/Notifications";
import { AboutForm } from "./AboutForm";
import { AutoSendSection } from "./AutoSendSection";
import { BackupSection } from "./BackupSection";
import { LearnedSection } from "./LearnedSection";
import { QuietSection } from "./QuietSection";
import { RulesSection } from "./RulesSection";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="stack" aria-label={title}><h2>{title}</h2>{children}</section>;
}

export function SettingsScreen({ data, actions }: { data: Data; actions: Actions }) {
  const { claude, gmail } = data.setup;
  const { laptop } = data.health;
  return (
    <>
      <header className="screen-head"><h1>Settings</h1></header>
      <Card>
        <ListRow title="Setup" subtitle={`Claude ${claude.state === "done" ? "on" : "off"} · Gmail ${gmail.state === "connected" ? "on" : "off"}`}
          trailing={<Link to="/setup" className="btn btn-secondary btn-sm" aria-label="Open Setup">Open</Link>} />
        {laptop && (
          <ListRow title="Phone" subtitle="Use Aide on your phone, anywhere"
            trailing={<Link to="/phone" className="btn btn-secondary btn-sm" aria-label="Open Phone">Open</Link>} />
        )}
      </Card>
      <Section title="About you"><Card><AboutForm profile={data.profile} actions={actions} /></Card></Section>
      <Section title="Notifications"><Notifications actions={actions} /></Section>
      <Section title="Quiet mode"><QuietSection quiet={data.brief.quiet} actions={actions} /></Section>
      <Section title="Auto-send"><AutoSendSection actions={actions} laptop={laptop} /></Section>
      <Section title="Rules"><RulesSection actions={actions} /></Section>
      <Section title="Learned from your edits"><LearnedSection actions={actions} /></Section>
      <Section title="Backup">{laptop ? <BackupSection actions={actions} /> : <Card><p className="muted">Backups are made on your laptop.</p></Card>}</Section>
    </>
  );
}
