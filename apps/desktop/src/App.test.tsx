import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { demoWorkspace } from "./mockWorkspace";
import * as desktop from "./tauri";
import type { Task } from "./types";

beforeEach(() => {
  vi.spyOn(desktop, "loadAudio").mockResolvedValue(null);
  vi.spyOn(desktop, "saveSelection").mockResolvedValue(undefined);
  vi.spyOn(desktop, "currentJob").mockResolvedValue(null);
  vi.spyOn(desktop, "loadDemoWorkspace").mockResolvedValue(demoWorkspace);
  vi.spyOn(desktop, "loadRuntimeStatus").mockResolvedValue({ mode: "mock", online: false, host: "tauri" });
});

afterEach(cleanup);

describe("desktop review shell", () => {
  it("ignores a slow bookmark read after a more recent file choice", async () => {
    const reads: FileReader[] = [];
    vi.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) {
      reads.push(this);
    });
    render(<App />);
    const input = await screen.findByLabelText("打开演示书签");
    for (const name of ["first.json", "second.json"]) {
      fireEvent.change(input, { target: { files: [new File(["{}"], name)] } });
    }
    const finish = (reader: FileReader, lineId: number) => {
      Object.defineProperty(reader, "result", { value: JSON.stringify({ ...demoWorkspace.selection, lineId }) });
      reader.dispatchEvent(new ProgressEvent("load"));
    };
    await act(async () => finish(reads[0], 2));
    expect(desktop.saveSelection).not.toHaveBeenCalled();
    await act(async () => finish(reads[1], 1));
    expect(desktop.saveSelection).toHaveBeenCalledWith(demoWorkspace.selection);
  });

  it("opens only a current demo bookmark and discards the filename", async () => {
    render(<App />);
    const input = await screen.findByLabelText("打开演示书签");
    const bookmark = { date: demoWorkspace.date, documentId: "main", revision: 1, lineId: 2 };
    function choose(data: object) {
      const file = new File([JSON.stringify(data)], "private.json");
      fireEvent.change(input, { target: { files: [file] } });
    }
    choose({ ...bookmark, revision: 2 });
    expect((await screen.findByRole("alert")).textContent).toContain("书签");
    expect(desktop.saveSelection).not.toHaveBeenCalled();
    choose(bookmark);
    await screen.findByText("普通文档 · 第 2 行");
    expect(desktop.saveSelection).toHaveBeenCalledWith(bookmark);
    expect(screen.queryByText(/private/)).toBeNull();
  });

  it("cancels only the active task for this document", async () => {
    vi.mocked(desktop.currentJob).mockResolvedValue({ id: 7, state: "Running", parent: null });
    const cancel = vi.spyOn(desktop, "cancelMockTranscription")
      .mockResolvedValue({ id: 7, state: "Cancelled", parent: null });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "取消任务" }));
    await screen.findByText("已取消");
    expect(cancel).toHaveBeenCalledWith(demoWorkspace.selection, 7);
  });

  it("blocks task controls while a new line is saving and resumes polling with that line", async () => {
    let saved!: () => void;
    vi.mocked(desktop.saveSelection).mockReturnValueOnce(new Promise<void>((resolve) => { saved = resolve; }));
    const running: Task = { id: 7, state: "Running", parent: null };
    vi.mocked(desktop.currentJob).mockResolvedValueOnce(running).mockResolvedValueOnce(running)
      .mockResolvedValue({ ...running, state: "Succeeded" });
    render(<App />);
    await screen.findByRole("button", { name: "取消任务" });
    fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
    await screen.findByText("正在保存位置…");
    expect(screen.getByRole("status").textContent).toContain("保存");
    expect(screen.queryByRole("button", { name: /取消任务|模拟转写|刷新任务/ })).toBeNull();
    expect(desktop.currentJob).toHaveBeenCalledTimes(1);
    await act(async () => saved());
    const next = { ...demoWorkspace.selection, lineId: 2 };
    expect(desktop.currentJob).toHaveBeenNthCalledWith(2, next);
    await screen.findByText("模拟完成", {}, { timeout: 2000 });
    expect(desktop.currentJob).toHaveBeenLastCalledWith(next);
  });

  it("discards a late task read from the previous line in the same document", async () => {
    let finish!: (value: Task) => void;
    vi.mocked(desktop.currentJob).mockReturnValueOnce(new Promise<Task>((resolve) => { finish = resolve; }))
      .mockResolvedValue({ id: 8, state: "Succeeded", parent: null });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /第 2 行/ }));
    await screen.findByText("模拟完成");
    await act(async () => finish({ id: 7, state: "Interrupted", parent: null }));
    expect(screen.getByRole("status").textContent).toContain("mock-main #8");
    expect(screen.queryByRole("button", { name: "重试模拟转写" })).toBeNull();
  });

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
    expect(screen.getByRole("status").textContent).toContain("保存");
    expect(screen.queryByRole("button", { name: /取消任务|模拟转写|刷新任务/ })).toBeNull();
    expect(desktop.currentJob).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "重新保存" }));
    await screen.findByText("位置已保存");
    const special = { ...demoWorkspace.selection, documentId: "special-demo" };
    expect(desktop.saveSelection).toHaveBeenLastCalledWith(special);
    await screen.findByRole("button", { name: "运行模拟转写" });
    expect(desktop.currentJob).toHaveBeenLastCalledWith(special);
  });

  it("shows interrupted jobs on restart and only retries on request", async () => {
    vi.mocked(desktop.currentJob).mockResolvedValue({ id: 1, state: "Interrupted", parent: null });
    const start = vi.spyOn(desktop, "runMockTranscription").mockResolvedValue({ id: 2, state: "Succeeded", parent: 1 });
    render(<App />);
    await screen.findByText("已中断");
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "重试模拟转写" }));
    await screen.findByText("模拟完成");
    expect(start).toHaveBeenCalledWith(demoWorkspace.selection, 1);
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
    let resolve!: (value: Task) => void;
    let reject!: () => void;
    const pending = new Promise<Task>((done, fail) => { resolve = done; reject = fail; });
    const start = vi.spyOn(desktop, "runMockTranscription")
      .mockReturnValueOnce(pending).mockResolvedValueOnce({ id: 2, state: "Succeeded", parent: null });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "运行模拟转写" }));
    expect(start).toHaveBeenCalledWith(demoWorkspace.selection, null);
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: /普通文档/ }));
    fireEvent.click(await screen.findByRole("button", { name: "运行模拟转写" }));
    await screen.findByText(/mock-main #2/);
    await act(async () => {
      if (outcome === "success") resolve({ id: 1, state: "Succeeded", parent: null });
      else reject();
    });
    expect(screen.getByRole("status").textContent).toContain("mock-main #2");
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
