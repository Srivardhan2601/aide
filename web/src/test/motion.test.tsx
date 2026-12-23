import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScoreFlip, SixHit, Stumps, UndoDelivery } from "../design/components";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("UndoDelivery", () => {
  it("sends when the ball reaches the stumps, not before", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<UndoDelivery seconds={5} onUndo={() => {}} onDone={onDone}>Sending…</UndoDelivery>);
    act(() => vi.advanceTimersByTime(4900));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(100));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Undo stops the delivery: nothing is sent", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const onUndo = vi.fn();
    const { unmount } = render(<UndoDelivery seconds={5} onUndo={onUndo} onDone={onDone}>Sending…</UndoDelivery>);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalled();
    unmount(); // the parent removes it on undo
    act(() => vi.advanceTimersByTime(10_000));
    expect(onDone).not.toHaveBeenCalled();
  });

  it("re-rendering doesn't restart the clock", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const { rerender } = render(<UndoDelivery seconds={5} onUndo={() => {}} onDone={onDone}>a</UndoDelivery>);
    act(() => vi.advanceTimersByTime(3000));
    rerender(<UndoDelivery seconds={5} onUndo={() => {}} onDone={onDone}>b</UndoDelivery>);
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("decorative motion", () => {
  it("SixHit only renders while playing, hidden from screen readers", () => {
    const { container, rerender } = render(<SixHit play={false} />);
    expect(container.firstChild).toBeNull();
    rerender(<SixHit play />);
    expect((container.firstChild as HTMLElement).getAttribute("aria-hidden")).toBe("true");
  });

  it("Stumps fly only when asked", () => {
    const { container, rerender } = render(<Stumps />);
    expect(container.querySelector(".stumps-fly")).toBeNull();
    rerender(<Stumps fly />);
    expect(container.querySelector(".stumps-fly")).not.toBeNull();
  });

  it("ScoreFlip shows the value", () => {
    const { container } = render(<ScoreFlip value="13" />);
    expect(container.textContent).toBe("13");
  });
});
