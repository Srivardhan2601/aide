import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Approval } from "../api/schema";
import { dueText, greeting, minutes } from "../app/format";
import type { Actions } from "../app/useAide";
import { ApprovalCard } from "../features/approvals/ApprovalCard";
import { laterOptions } from "../features/approvals/LaterSheet";

afterEach(cleanup);

const approval: Approval = {
  id: 7, messageId: 7, channel: "gmail", from: "Professor", original: "Please confirm.", draft: "Confirmed.",
  tone: "default", bucket: "auto", bucketLabel: "Auto-handle", reason: "", confidence: "high", status: "pending",
  sendAt: null, createdAt: "2026-12-22T10:00:00Z", updatedAt: "2026-12-22T10:00:00Z", snoozeUntil: null, autoSent: false, urgent: false,
};
const fakes = () => ({
  save: vi.fn(async () => true), approve: vi.fn(async () => true), skip: vi.fn(), tone: vi.fn(async () => true),
}) as unknown as Actions;
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Aide's draft");

describe("ApprovalCard", () => {
  it("shows a new draft from the server, but never over your typing", () => {
    const actions = fakes();
    const { rerender } = render(<ApprovalCard approval={approval} actions={actions} connected />);
    rerender(<ApprovalCard approval={{ ...approval, draft: "Yes, confirmed." }} actions={actions} connected />);
    expect(box().value).toBe("Yes, confirmed.");
    fireEvent.change(box(), { target: { value: "I'll be there" } });
    rerender(<ApprovalCard approval={{ ...approval, draft: "Server draft" }} actions={actions} connected />);
    expect(box().value).toBe("I'll be there");
  });

  it("approves exactly the text on screen", async () => {
    const actions = fakes();
    render(<ApprovalCard approval={approval} actions={actions} connected />);
    fireEvent.change(box(), { target: { value: "See you at 11." } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(actions.approve).toHaveBeenCalledWith(7, "See you at 11.", expect.any(Promise));
  });

  it("won't approve an empty reply", () => {
    render(<ApprovalCard approval={approval} actions={fakes()} connected />);
    fireEvent.change(box(), { target: { value: "  " } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Approve" }).disabled).toBe(true);
  });

  it("says when approving won't really send", () => {
    render(<ApprovalCard approval={{ ...approval, channel: "telegram" }} actions={fakes()} connected={false} />);
    expect(screen.getByText(/Telegram isn't connected yet/)).toBeTruthy();
  });

  it("copies the text on screen, for apps Aide can't send on", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const actions = { ...fakes(), say: vi.fn() } as unknown as Actions;
    render(<ApprovalCard approval={{ ...approval, channel: "whatsapp" }} actions={actions} connected={false} />);
    fireEvent.change(box(), { target: { value: "On my way" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy reply" })));
    vi.unstubAllGlobals();
    expect(writeText).toHaveBeenCalledWith("On my way");
    expect(actions.say).toHaveBeenCalledWith("Copied. Paste it in WhatsApp.");
  });
});

describe("laterOptions", () => {
  const labels = (now: Date, exam?: string) => laterOptions(now, exam).map((o) => o.label);
  it("drops 'this evening' once it is evening, and always looks ahead", () => {
    expect(labels(new Date(2026, 11, 22, 10))).toContain("This evening");
    const late = new Date(2026, 11, 22, 21);
    expect(labels(late)).not.toContain("This evening");
    for (const o of laterOptions(late, "2026-12-22")) expect(o.until.getTime()).toBeGreaterThan(late.getTime());
  });
  it("offers the morning after an exam", () => {
    const o = laterOptions(new Date(2026, 11, 22, 10), "2026-12-31").find((x) => x.label === "After your exam");
    expect(o?.until).toEqual(new Date(2027, 0, 1, 8));
  });
});

describe("wording", () => {
  const now = new Date(2026, 11, 22, 20);
  it("names days the way people do", () => {
    expect(dueText({ dueDate: "2026-12-22", dueTime: null }, now)).toBe("Today");
    expect(dueText({ dueDate: "2026-12-23", dueTime: "17:00" }, now)).toMatch(/^Tomorrow, 5:00\sPM$/);
    expect(dueText({ dueDate: "2026-12-21", dueTime: null }, now)).toBe("Yesterday");
  });
  it("greets by the clock and writes durations", () => {
    expect(greeting(now)).toBe("Good evening");
    expect([minutes(45), minutes(60), minutes(90)]).toEqual(["45 min", "1 hr", "1 hr 30 min"]);
  });
});
