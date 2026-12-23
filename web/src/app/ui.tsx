// Small pieces the screens share.
import type { ReactNode } from "react";
import { BallSpinner, Button, Sheet } from "../design/components";

export function Loading({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return error
    ? <p className="banner banner-bad" role="alert">{error} <button type="button" className="link-btn" onClick={onRetry}>Try again</button></p>
    : <div className="loading"><BallSpinner label="Loading…" /></div>;
}

/** Ask before something that can't be undone. */
export function ConfirmSheet({ open, title, action, children, onConfirm, onClose }: {
  open: boolean; title: string; action: string; children: ReactNode; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <div className="form">
        <p>{children}</p>
        <div className="form-actions">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={() => { onClose(); onConfirm(); }}>{action}</Button>
        </div>
      </div>
    </Sheet>
  );
}
