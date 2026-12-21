import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { demoWorkspace } from "./mockWorkspace";
import * as desktop from "./tauri";

beforeEach(() => {
  vi.spyOn(desktop, "saveSelection").mockResolvedValue(undefined);
  vi.spyOn(desktop, "currentJob").mockResolvedValue(null);
  vi.spyOn(desktop, "loadDemoWorkspace").mockResolvedValue(demoWorkspace);
  vi.spyOn(desktop, "loadRuntimeStatus").mockResolvedValue({ mode: "mock", online: false, host: "tauri" });
});

afterEach(cleanup);

describe("desktop review shell", () => {
  it("restores the persisted line and surfaces a failed save without pretending it succeeded", async () => {
    vi.mocked(desktop.loadDemoWorkspace).mockResolvedValue({
      ...demoWorkspace,
      selection: { date: demoWorkspace.date, documentId: "main", revision: 1, lineId: 2 },
    });
    vi.mocked(desktop.saveSelection).mockRejectedValueOnce("StorageFull");
    render(<App />);
    expect(await screen.findByText("普通文档 · 第 2 行")).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect((await screen.findByRole("alert")).textContent).toContain("磁盘空间不足");
    fireEvent.click(screen.getByRole("button", { name: "重新保存" }));
    await screen.findByText("位置已保存");
    expect(desktop.saveSelection).toHaveBeenLastCalledWith({
      date: demoWorkspace.date, documentId: "special-demo", revision: 1, lineId: 1,
    });
  });

  it("shows interrupted jobs on restart and only retries on request", async () => {
    vi.mocked(desktop.currentJob).mockResolvedValue({ id: 1, state: "Interrupted", parent: null });
    const start = vi.spyOn(desktop, "runMockTranscription").mockResolvedValue({ id: 2, state: "Succeeded", parent: 1 });
    render(<App />);
    await screen.findByText("已中断");
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "重试模拟转写" }));
    await screen.findByText("模拟完成");
    expect(start).toHaveBeenCalledWith("main", 1);
  });

  it("explains why a second instance cannot write", async () => {
    vi.mocked(desktop.loadDemoWorkspace).mockRejectedValue("Busy");
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("另一个窗口");
  });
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
