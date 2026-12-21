import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { demoWorkspace } from "./mockWorkspace";
import * as desktop from "./tauri";

beforeEach(() => {
  vi.spyOn(desktop, "loadDemoWorkspace").mockResolvedValue(demoWorkspace);
  vi.spyOn(desktop, "loadRuntimeStatus").mockResolvedValue({ mode: "mock", online: false, host: "tauri" });
});

afterEach(cleanup);

describe("desktop review shell", () => {
  it("switches same-day documents with keyboard and scopes the selected line", async () => {
    render(<App />);
    const main = await screen.findByRole("option", { name: /普通文档/ });
    fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
    expect(screen.getByText("普通文档 · 第 2 行")).toBeTruthy();
    main.focus();
    fireEvent.keyDown(main, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("option", { name: /特别录音/ }));
    expect(screen.getByText("特别录音 · 第 1 行")).toBeTruthy();
    expect(screen.getAllByText("演示乙：记录完成。")).toHaveLength(2);
    expect(screen.queryByText("演示甲：保留问题。")).toBeNull();
    fireEvent.click(main);
    expect(screen.getByText("普通文档 · 第 1 行")).toBeTruthy();
  });

  it.each(["success", "failure"])("ignores late %s even after switching back", async (outcome) => {
    let resolve!: (value: string) => void;
    let reject!: () => void;
    const pending = new Promise<string>((done, fail) => { resolve = done; reject = fail; });
    const start = vi.spyOn(desktop, "runMockTranscription")
      .mockReturnValueOnce(pending).mockResolvedValueOnce("new-id");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "运行模拟转写" }));
    expect(start).toHaveBeenCalledWith("main");
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: /普通文档/ }));
    fireEvent.click(screen.getByRole("button", { name: "运行模拟转写" }));
    await screen.findByText(/new-id/);
    await act(async () => {
      if (outcome === "success") resolve("old-id");
      else reject();
    });
    expect(screen.getByRole("status").textContent).toContain("new-id");
  });

  it("never substitutes a browser fixture for an empty host response", async () => {
    vi.mocked(desktop.loadDemoWorkspace).mockResolvedValue({ ...demoWorkspace, documents: [] });
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("暂无文档");
    expect(screen.queryByText(/演示甲/)).toBeNull();
  });

  it("reports a host failure without displaying fixture data or error details", async () => {
    vi.mocked(desktop.loadDemoWorkspace).mockRejectedValue(new Error("private detail"));
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("无法加载");
    expect(screen.queryByText(/演示甲|private detail/)).toBeNull();
  });
});
