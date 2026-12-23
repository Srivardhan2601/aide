import { useState } from "react";
import { api } from "../../api/client";
import { ConfirmSheet } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { Card } from "../../design/components";
import { FileButton } from "../setup/FileButton";

export function BackupSection({ actions }: { actions: Actions }) {
  const [backup, setBackup] = useState<{ name: string; data: unknown } | null>(null);
  const restore = async () => {
    if (await actions.run(() => api.restore(backup?.data))) location.reload(); // everything on screen may have changed
  };
  return (
    <Card>
      <div className="form">
        <p className="muted">One file with your messages, tasks and settings. It never includes your Google sign-in or Claude key. Keep it private.</p>
        <div className="wrap">
          <a className="btn btn-secondary" href="/api/backup" download>Download a backup</a>
          <FileButton label="Restore a backup" onFile={(name, data) => setBackup({ name, data })} onError={actions.say} />
        </div>
      </div>
      <ConfirmSheet open={backup !== null} title="Replace everything?" action="Restore" onClose={() => setBackup(null)} onConfirm={() => void restore()}>
        Everything in Aide is replaced with {backup?.name}. Aide saves a copy of what you have now first.
      </ConfirmSheet>
    </Card>
  );
}
