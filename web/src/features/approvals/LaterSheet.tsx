import { clock, dayName } from "../../app/format";
import { Button, Sheet } from "../../design/components";

const MORNING = 8;
const EVENING = 19;

const at = (now: Date, days: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);

/** When a reply can come back. `examDate` (YYYY-MM-DD) adds "after your exam". */
export function laterOptions(now: Date, examDate?: string): { label: string; until: Date }[] {
  const out = [{ label: "In an hour", until: new Date(now.getTime() + 3_600_000) }];
  if (now.getHours() < EVENING - 1) out.push({ label: "This evening", until: at(now, 0, EVENING) });
  out.push({ label: "Tomorrow morning", until: at(now, 1, MORNING) });
  if (examDate) out.push({ label: "After your exam", until: at(new Date(`${examDate}T00:00`), 1, MORNING) });
  out.push({ label: "In 3 days", until: at(now, 3, MORNING) });
  return out;
}

type Props = { open: boolean; examDate?: string; onClose: () => void; onPick: (until: Date) => void };

export function LaterSheet({ open, examDate, onClose, onPick }: Props) {
  return (
    <Sheet open={open} title="Remind me later" onClose={onClose}>
      <div className="choices">
        {open && laterOptions(new Date(), examDate).map((o) => (
          <Button key={o.label} className="choice" onClick={() => onPick(o.until)}>
            <span>{o.label}</span>
            <span className="muted">{dayName(o.until)}, {clock(o.until)}</span>
          </Button>
        ))}
      </div>
    </Sheet>
  );
}
