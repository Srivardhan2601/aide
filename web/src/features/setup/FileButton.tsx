import { useRef } from "react";
import { Button } from "../../design/components";

/** Pick a .json file and read it here in the browser. */
export function FileButton({ label, onFile, onError }: { label: string; onFile: (name: string, data: unknown) => void; onError: (m: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button onClick={() => input.current?.click()}>{label}</Button>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label={label} onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = ""; // so the same file can be picked again
        if (!file) return;
        let data: unknown;
        try {
          data = JSON.parse(await file.text());
        } catch {
          return onError("That file couldn't be read. Pick the .json file.");
        }
        onFile(file.name, data);
      }} />
    </>
  );
}
