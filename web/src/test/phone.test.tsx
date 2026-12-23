import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../app/App";
import type { Actions } from "../app/useAide";
import { Pair } from "../features/phone/Pair";
import { PhoneScreen } from "../features/phone/PhoneScreen";
import { AutoSendSection } from "../features/settings/AutoSendSection";

let calls: { method: string; path: string; body: unknown }[];
let routes: Record<string, () => unknown>;
let missing: number; // the status for anything not in `routes`

beforeEach(() => {
  calls = [];
  routes = {};
  missing = 404;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = url.replace(/^\/api/, "");
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response(JSON.stringify({ detail: "Not found" }), { status: missing });
    const out = handler();
    return out === undefined ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const said = vi.fn();
const actions = { say: said } as unknown as Actions;
const access = (over = {}) => ({ state: "off", host: "laptop.tail1.ts.net", detail: "Tailscale is ready.", url: null, devices: [], ...over });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("Phone", () => {
  it("shows Tailscale's page to approve when turning on needs it", async () => {
    routes = {
      "GET /phone": () => access(),
      "POST /phone/on": () => access({ problem: "Tailscale needs your OK once.", problemUrl: "https://login.tailscale.com/f/serve?node=1" }),
    };
    render(<PhoneScreen actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on phone access" }));
    const link = await screen.findByRole("link", { name: "Open the Tailscale page" });
    expect(link.getAttribute("href")).toBe("https://login.tailscale.com/f/serve?node=1");
    expect(screen.queryByText("Pair a phone")).toBeNull();
  });

  it("shows a pairing code, and removes a phone", async () => {
    let devices = [{ id: "a1", name: "iPhone", created: "2026-12-22T10:00:00Z" }];
    routes = {
      "GET /phone": () => access({ state: "on", url: "https://laptop.tail1.ts.net", devices }),
      "POST /phone/code": () => ({ pin: "012345", expires: "2999-01-01T00:00:00Z" }),
      "DELETE /phone/devices/a1": () => { devices = []; return undefined; },
    };
    render(<PhoneScreen actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pair a phone" }));
    await screen.findByText("012 345");
    click("Remove iPhone");
    await waitFor(() => expect(said).toHaveBeenCalledWith("iPhone can't use Aide any more."));
    await waitFor(() => expect(screen.queryByText("Paired phones")).toBeNull());
  });
});

describe("Pairing", () => {
  it("an unpaired phone sees only the pairing screen", async () => {
    missing = 401;
    render(<App />);
    await screen.findByRole("heading", { name: "Pair this phone" });
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("stays after a wrong code, and lets you in after the right one", async () => {
    const onPaired = vi.fn();
    render(<Pair onPaired={onPaired} />);
    const type = (v: string) => fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: v } });
    type("111111");
    click("Pair this device");
    await screen.findByRole("alert");
    expect(onPaired).not.toHaveBeenCalled();
    routes = { "POST /pair": () => ({ paired: true }) };
    type("22 22-22");
    click("Pair this device");
    await waitFor(() => expect(onPaired).toHaveBeenCalled());
    expect(calls.at(-1)?.body).toEqual({ pin: "222222" });
  });

  it("a phone can't change auto-send", async () => {
    routes = { "GET /autosend": () => ({ enabled: false, dailyCap: 10, sentToday: 0 }) };
    render(<AutoSendSection actions={actions} laptop={false} />);
    await act(async () => {});
    expect((await screen.findByRole<HTMLInputElement>("switch")).disabled).toBe(true);
  });
});
