import type { HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function Card({ seam, className = "", ...rest }: HTMLAttributes<HTMLElement> & { seam?: boolean }) {
  // `seam`: a stitched ball-seam line along the top, for the one card that matters most on a screen.
  return <section className={`card ${seam ? "card-seam" : ""} ${className}`} {...rest} />;
}

type Tone = "neutral" | "outfield" | "ball" | "willow" | "success" | "warn";

export function Badge({ tone = "neutral", icon, children }: { tone?: Tone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={`badge badge-${tone}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name.replace(/[^\p{L}\s]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size }} aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
}: { leading?: ReactNode; title: ReactNode; subtitle?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="list-row">
      {leading && <div className="list-lead">{leading}</div>}
      <div className="list-body">
        <div className="list-title">{title}</div>
        {subtitle && <div className="list-sub">{subtitle}</div>}
      </div>
      {trailing && <div className="list-trail">{trailing}</div>}
    </div>
  );
}

export function EmptyState({ icon = "stumps", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={28} /></span>
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}
