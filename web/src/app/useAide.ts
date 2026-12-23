// The app's live state: what the server knows, refreshed every few seconds, and the actions that change it.
// It lives above the screens, so an undo keeps counting while you move between them.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type Tone } from "../api/client";
import type { Approval, Brief, Deadline, Health, Profile, Setup, Stats } from "../api/schema";
import { channelName } from "./format";

const REFRESH_MS = 5000;
export const SKIP_UNDO_MS = 5000;

export type Data = {
  pending: Approval[]; sending: Approval[]; snoozed: Approval[];
  brief: Brief; stats: Stats; profile: Profile; health: Health; setup: Setup;
};
export type Notice = { id: number; text: string; undo?: () => void };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Try again.");

export function useAide() {
  const [data, setData] = useState<Data | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [unpaired, setUnpaired] = useState(false); // a phone this laptop doesn't know
  const [notice, setNotice] = useState<Notice | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set());
  const latest = useRef(0);
  const skipTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const refresh = useCallback(async () => {
    const mine = ++latest.current; // only the newest refresh counts, so a slow old answer can't undo a new one
    try {
      const [pending, sending, snoozed, brief, stats, profile, health, setup] = await Promise.all([
        api.pending(), api.sending(), api.snoozed(), api.brief(), api.stats(), api.profile(), api.health(), api.setup(),
      ]);
      if (mine !== latest.current) return;
      setData({ pending, sending, snoozed, brief, stats, profile, health, setup });
      setOffline(null);
      setUnpaired(false);
    } catch (e) {
      if (mine !== latest.current) return;
      if (e instanceof ApiError && e.status === 401) setUnpaired(true);
      else setOffline(message(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const tick = () => document.visibilityState === "visible" && void refresh();
    const timer = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  const say = useCallback((text: string, undo?: () => void) => setNotice({ id: Date.now(), text, undo }), []);
  const dismiss = useCallback(() => setNotice(null), []);

  const actions = useMemo(() => {
    /** Do something, then show the server's new state. A failure is said out loud; returns whether it worked. */
    const act = async (work: () => Promise<unknown>): Promise<boolean> => {
      let ok = true;
      try {
        await work();
      } catch (e) {
        ok = false;
        say(message(e));
      }
      await refresh();
      return ok;
    };
    const unskip = (id: number) => setSkipped((old) => new Set([...old].filter((x) => x !== id)));

    return {
      run: act,
      refresh,
      say,
      save: (id: number, draft: string) => act(() => api.edit(id, draft)),
      approve: (id: number, draft: string, hold: Promise<unknown>) =>
        act(() => Promise.all([api.approve(id, draft), hold])), // `hold` lets the six leave the card first
      undo: (id: number) => act(() => api.undo(id)),
      tone: (id: number, tone: Tone) => act(() => api.tone(id, tone)),
      revise: (id: number, instruction: string) => act(() => api.revise(id, instruction)),
      later: async (a: Approval, until: Date) => {
        if (await act(() => api.snooze(a.id, until))) say(`${a.from} moved to later`, () => void act(() => api.unsnooze(a.id)));
      },
      bringBack: (id: number) => act(() => api.unsnooze(id)),

      /** Skipping can't be taken back on the server, so it waits here until the undo has passed. */
      skip: (a: Approval) => {
        setSkipped((old) => new Set(old).add(a.id));
        skipTimers.current.set(a.id, setTimeout(async () => {
          skipTimers.current.delete(a.id);
          await act(() => api.reject(a.id));
          unskip(a.id);
        }, SKIP_UNDO_MS));
        say(`Skipped ${a.from}`, () => {
          clearTimeout(skipTimers.current.get(a.id));
          skipTimers.current.delete(a.id);
          unskip(a.id);
        });
      },

      /** The undo window has closed: wait for the server to finish, then say what really happened. */
      delivered: async (a: Approval) => {
        try {
          for (let i = 0; i < 40; i++) {
            const { status } = await api.approval(a.id);
            if (status === "pending") {
              say(`Couldn't send to ${a.from}. The reply is back in your list.`);
              break;
            }
            if (status === "sent") {
              const sent = (await api.activity()).find((x) => x.id === a.id);
              say(sent?.transport === "mock"
                ? `Saved, not sent: ${channelName(a.channel)} isn't connected yet`
                : `Sent to ${a.from}`);
              break;
            }
            await sleep(300);
          }
        } catch (e) {
          say(message(e));
        }
        await refresh();
      },

      tickStudy: (id: number, done: boolean) => act(() => api.tickStudy(id, done)),
      tickDeadline: async (d: Deadline) => {
        if (await act(() => api.tickDeadline(d.id, true))) say(`Done: ${d.title}`, () => void act(() => api.tickDeadline(d.id, false)));
      },
    };
  }, [refresh, say]);

  const shown = useMemo(
    () => data && { ...data, pending: data.pending.filter((a) => !skipped.has(a.id)) },
    [data, skipped],
  );
  return { data: shown, offline, unpaired, notice, dismiss, refresh, actions };
}

export type Actions = ReturnType<typeof useAide>["actions"];
