import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Avatar, Checkbox, IconButton, Overs, Segmented, Sheet, Switch } from "../design/components";

afterEach(cleanup);

describe("Overs", () => {
  it("marks done, current and remaining balls, six to an over", () => {
    const { container } = render(<Overs label="Study" done={7} total={9} />);
    expect(container.querySelectorAll(".over")).toHaveLength(2);
    expect(container.querySelectorAll(".ball-done")).toHaveLength(7);
    expect(container.querySelectorAll(".ball-current")).toHaveLength(1);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("7 of 9 done");
  });

  it("copes with odd input", () => {
    const { container } = render(<Overs label="Study" done={10} total={3} />);
    expect(container.querySelectorAll(".ball-done")).toHaveLength(3);
    expect(container.querySelectorAll(".ball-current")).toHaveLength(0);
    render(<Overs label="Empty" done={-2} total={-1} />);
  });
});

describe("controls", () => {
  it("Switch reports and toggles its state", () => {
    const onChange = vi.fn();
    render(<Switch label="Auto-send" checked={false} onChange={onChange} />);
    const sw = screen.getByRole("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("Checkbox is a real checkbox for screen readers", () => {
    const onChange = vi.fn();
    render(<Checkbox label="Trees" checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText("Trees"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("Segmented is a radio group", () => {
    const onChange = vi.fn();
    render(<Segmented label="Tone" value="a" onChange={onChange} options={[{ value: "a", label: "A" }, { value: "b", label: "B" }]} />);
    expect(screen.getByRole("radio", { name: "A" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "B" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("IconButton is named for screen readers", () => {
    render(<IconButton icon="mic" label="Talk to Aide" />);
    expect(screen.getByRole("button", { name: "Talk to Aide" })).toBeTruthy();
  });
});

describe("Sheet", () => {
  it("is a dialog that closes on Escape", () => {
    const onClose = vi.fn();
    render(<Sheet open title="Add" onClose={onClose}><p>Hi</p></Sheet>);
    expect(screen.getByRole("dialog", { name: "Add" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("Avatar", () => {
  it("uses initials and ignores symbols", () => {
    const { container } = render(<Avatar name="@maya designs" />);
    expect(container.textContent).toBe("MD");
  });
});
