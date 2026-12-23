import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (e: { error: string }) => void; onend: () => void; start(): void; abort(): void; stop(): void;
};
const Speech = (): (new () => Recognition) | undefined =>
  (window as never as Record<string, new () => Recognition>).SpeechRecognition ?? (window as never as Record<string, new () => Recognition>).webkitSpeechRecognition;

const WHY: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for Aide in your browser settings.",
  "service-not-allowed": "This browser doesn't allow voice typing here.",
  "no-speech": "I didn't hear anything. Try again.",
  network: "Voice typing needs the internet.",
};

/** Voice typing with the browser's own speech service. `onText` gets everything heard since the tap, as it grows. */
export function useDictation(onText: (text: string) => void, onProblem: (why: string) => void) {
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const cb = useRef({ onText, onProblem });
  cb.current = { onText, onProblem };
  const stop = useCallback(() => rec.current?.stop(), []);
  useEffect(() => () => rec.current?.abort(), []);
  const start = useCallback(() => {
    const S = Speech();
    if (!S) return;
    hush();
    rec.current?.abort();
    const r = rec.current = new S();
    r.lang = "en-IN";
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => { if (rec.current === r) cb.current.onText(Array.from(e.results, (x) => x[0]!.transcript.trim()).join(" ")); };
    r.onerror = (e) => { if (e.error !== "aborted") cb.current.onProblem(WHY[e.error] ?? "Voice typing stopped. Try again."); };
    r.onend = () => { if (rec.current === r) setListening(false); };
    r.start();
    setListening(true);
  }, []);
  return { supported: !!Speech(), listening, start, stop };
}

/** Hear one thing said, then stop. Resolves with "" if nothing was heard. `onPartial` shows words as they come. */
export function listenOnce(onPartial: (text: string) => void): { heard: Promise<string>; cancel: () => void } | null {
  const S = Speech();
  if (!S) return null;
  hush();
  const r = new S();
  r.lang = "en-IN";
  r.interimResults = true;
  r.continuous = false;
  let text = "";
  const heard = new Promise<string>((resolve, reject) => {
    r.onresult = (e) => { text = Array.from(e.results, (x) => x[0]!.transcript).join("").trim(); onPartial(text); };
    r.onerror = (e) => { if (e.error !== "aborted" && e.error !== "no-speech") reject(new Error(WHY[e.error] ?? "Couldn't hear that.")); };
    r.onend = () => resolve(text);
  });
  r.start();
  return { heard, cancel: () => { text = ""; r.abort(); } };
}
export const canListen = () => !!Speech();

/** Say something and wait until it's finished. One sentence at a time: Chrome cuts long speech off. */
export async function speak(text: string, still: () => boolean): Promise<void> {
  if (!canSpeak()) return;
  hush();
  for (const part of text.match(/[^.!?]+[.!?]*/g) ?? []) {
    if (!still()) return;
    await new Promise<void>((done) => {
      const u = new SpeechSynthesisUtterance(part.trim());
      u.lang = "en-IN";
      const guard = setTimeout(done, 2500 + part.length * 90); // some browsers never say they've finished
      u.onend = u.onerror = () => { clearTimeout(guard); done(); };
      speechSynthesis.speak(u);
    });
  }
}

export const canSpeak = () => "speechSynthesis" in window;
export function say(text: string): void {
  if (!canSpeak()) return;
  hush();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-IN";
  speechSynthesis.speak(u);
}
export function hush(): void { if (canSpeak()) speechSynthesis.cancel(); }
