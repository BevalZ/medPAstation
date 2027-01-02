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
  it("keeps a disputed citation visible after a doctor's independent confirmation", async () => {
    vi.spyOn(desktop, "saveReview").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByText("待核对 · 记录完成");
    fireEvent.click(screen.getByLabelText("医生确认"));
    fireEvent.click(screen.getByText("保存复盘"));
    await screen.findByText("复盘已保存");
    expect(screen.getByText("待核对 · 记录完成")).toBeTruthy();
    expect(screen.getByText("原文相符 · 稍后复核")).toBeTruthy();
    expect((screen.getByLabelText("证据方向") as HTMLSelectElement).value).toBe("Unassessed");
  });

  it("searches across documents and opens the exact row without changing it on input arrows", async () => {
    render(<App />);
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: " 记录 " } });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(desktop.saveSelection).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /特别录音.*记录完成/ }));
    await screen.findByText("位置已保存");
    expect(desktop.saveSelection).toHaveBeenCalledWith({ ...demoWorkspace.selection, documentId: "special-demo" });
    fireEvent.change(search, { target: { value: "问题" } });
    fireEvent.click(screen.getByRole("button", { name: /普通文档.*保留问题/ }));
    await screen.findByText("位置已保存");
    expect(desktop.saveSelection).toHaveBeenLastCalledWith({ ...demoWorkspace.selection, lineId: 2 });
    expect(screen.getByRole("button", { name: /00:00.800.*保留问题/, pressed: true })).toBeTruthy();
    fireEvent.change(search, { target: { value: "无法命中" } });
    expect(screen.getByText("没有符合条件的记录")).toBeTruthy();
  });

  it("omits blank note previews without hiding the matching transcript or changing the note", async () => {
    const write = vi.spyOn(desktop, "saveReview").mockResolvedValue(undefined);
    render(<App />);
    const note = await screen.findByLabelText<HTMLTextAreaElement>("人工批注");
    const blank = " \n\u3000";
    fireEvent.change(note, { target: { value: blank } });
    fireEvent.click(screen.getByText("保存复盘"));
    await screen.findByText("复盘已保存");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "稍后复核" } });
    expect(screen.getByRole("button", { name: /普通文档.*稍后复核/ })).toBeTruthy();
    expect(screen.getByText("有批注 0")).toBeTruthy();
    expect(screen.queryByText(/^批注 ·/)).toBeNull();
    expect(note.value).toBe(blank);
    expect(write).toHaveBeenCalledWith(demoWorkspace.selection, expect.objectContaining({ note: blank }));
  });

  it("shows the new quote from the top without moving focus or losing the previous draft", async () => {
    render(<App />);
    const note = await screen.findByLabelText("人工批注");
    const panel = () => screen.getByText("当前原话").closest("aside")!;
    panel().scrollTop = 180;
    fireEvent.change(note, { target: { value: "演示草稿" } });
    expect(panel().scrollTop).toBe(180);
    const next = screen.getByRole("button", { name: /第 2 行/ });
    next.focus();
    fireEvent.click(next);
    await screen.findByText("位置已保存");
    expect(panel().scrollTop).toBe(0);
    expect(document.activeElement).toBe(next);
    fireEvent.click(screen.getByRole("button", { name: /第 1 行/ }));
    await screen.findByText("位置已保存");
    expect(screen.getByDisplayValue("演示草稿")).toBeTruthy();
  });

  it("returns focus to search after clearing both the query and filter", async () => {
    render(<App />);
    const search = await screen.findByRole("searchbox");
    const filter = screen.getByRole("button", { name: /待办 0/ });
    fireEvent.change(search, { target: { value: "记录" } });
    fireEvent.click(filter);
    const clear = screen.getByRole("button", { name: "清空" });
    clear.focus();
    fireEvent.click(clear);
    expect(document.activeElement === search).toBe(true);
    expect((search as HTMLInputElement).value).toBe("");
    expect(filter.getAttribute("aria-pressed")).toBe("false");
    expect(desktop.saveSelection).not.toHaveBeenCalled();
  });

  it("clears the draft only when all edits match the saved review again", async () => {
    const write = vi.spyOn(desktop, "saveReview").mockResolvedValue(undefined);
    render(<App />);
    const note = await screen.findByLabelText("人工批注");
    const todo = screen.getByLabelText("加入待办");
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "保存复盘" });
    fireEvent.change(note, { target: { value: "演示批注" } });
    fireEvent.click(save);
    await screen.findByText("复盘已保存");

    fireEvent.change(note, { target: { value: "演示批注 " } });
    fireEvent.click(todo);
    fireEvent.click(todo);
    expect(screen.getByText("草稿未保存")).toBeTruthy();
    expect(save.disabled).toBe(false);

    fireEvent.change(note, { target: { value: "演示批注" } });
    expect(save.disabled).toBe(true);
    expect(screen.getByText("复盘已保存")).toBeTruthy();
    expect(screen.getByText("草稿 0")).toBeTruthy();
    expect(screen.queryByText(/退出前请保存/)).toBeNull();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("returns keyboard focus to the note when discarding an edit", async () => {
    const write = vi.spyOn(desktop, "saveReview").mockResolvedValue(undefined);
    render(<App />);
    const note = await screen.findByLabelText<HTMLTextAreaElement>("人工批注");
    fireEvent.change(note, { target: { value: "演示草稿" } });
    const discard = screen.getByRole("button", { name: "撤销修改" });
    discard.focus();
    fireEvent.click(discard);
    expect(document.activeElement).toBe(note);
    expect(note.value).toBe("");
    fireEvent.keyDown(note, { key: "ArrowLeft" });
    expect(desktop.saveSelection).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps keyboard retry available after a failed save and returns to the note on success", async () => {
    const write = vi.spyOn(desktop, "saveReview").mockRejectedValueOnce("StorageFull").mockResolvedValue(undefined);
    render(<App />);
    const note = await screen.findByLabelText("人工批注");
    fireEvent.change(note, { target: { value: "演示草稿" } });
    const save = screen.getByRole("button", { name: "保存复盘" });
    vi.spyOn(save.closest("aside")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 324, 480));
    save.focus();
    fireEvent.click(save);
    save.blur();
    await screen.findByRole("alert");
    expect(document.activeElement === save).toBe(true);
    fireEvent.click(save);
    await screen.findByText("复盘已保存");
    expect(document.activeElement === note).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    expect(desktop.saveSelection).not.toHaveBeenCalled();
  });

  it("keeps failed edits scoped, retries and indexes only committed reviews", async () => {
    const write = vi.spyOn(desktop, "saveReview").mockRejectedValueOnce("StorageFull").mockResolvedValue(undefined);
    render(<App />);
    const note = await screen.findByLabelText("人工批注");
    fireEvent.change(note, { target: { value: "核实日期" } });
    fireEvent.change(screen.getByLabelText("证据方向"), { target: { value: "Against" } });
    fireEvent.click(screen.getByLabelText("医生确认"));
    fireEvent.click(screen.getByLabelText("加入待办"));
    fireEvent.click(screen.getByText("保存复盘"));
    expect((await screen.findByRole("alert")).textContent).toContain("磁盘空间不足");
    expect(screen.getByText(/待办 0/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    await screen.findByText("位置已保存");
    expect((screen.getByLabelText("人工批注") as HTMLTextAreaElement).value).toBe("");
    fireEvent.keyDown(window, { key: "ArrowUp" });
    await screen.findByText("位置已保存");
    expect(screen.getByDisplayValue("核实日期")).toBeTruthy();
    fireEvent.click(screen.getByText("保存复盘"));
    fireEvent.click(await screen.findByText(/待办 1/));
    expect(write).toHaveBeenLastCalledWith(demoWorkspace.selection, {
      note: "核实日期", evidence: "Against", confirmed: true, todo: true,
    });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "核实日期" } });
    expect(screen.getByRole("button", { name: /普通文档.*核实日期/ })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("加入待办"));
    fireEvent.click(screen.getByText("保存复盘"));
    await screen.findByText("没有符合条件的记录");
  });

  it("applies a delayed save only to the original line", async () => {
    let finish!: () => void;
    vi.spyOn(desktop, "saveReview").mockReturnValueOnce(new Promise<void>((done) => { finish = done; }));
    render(<App />);
    fireEvent.click(await screen.findByLabelText("加入待办"));
    fireEvent.click(screen.getByText("保存复盘"));
    fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
    await act(async () => finish());
    await screen.findByText("普通文档 · 第 2 行");
    expect((screen.getByLabelText("加入待办") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByText(/待办 1/));
    fireEvent.click(screen.getByRole("button", { name: /普通文档.*稍后复核/ }));
    await screen.findByText("位置已保存");
    expect((screen.getByLabelText("加入待办") as HTMLInputElement).checked).toBe(true);
  });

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

  it("clears a stale bookmark error while reading the next file and reports a repeat failure", async () => {
    const reads: FileReader[] = [];
    vi.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) {
      reads.push(this);
    });
    render(<App />);
    const input = await screen.findByLabelText("打开演示书签");
    const choose = (name: string) => fireEvent.change(input, { target: { files: [new File(["{}"], name)] } });
    choose("demo.txt");
    expect(screen.getByRole("alert").textContent).toContain("书签无效");
    choose("demo.json");
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { reads[0].dispatchEvent(new ProgressEvent("error")); });
    expect(screen.getByRole("alert").textContent).toContain("书签无效");
    expect(desktop.saveSelection).not.toHaveBeenCalled();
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

  it("distinguishes an unreadable task from an idle one until refresh succeeds", async () => {
    let finish!: () => void;
    vi.mocked(desktop.currentJob).mockRejectedValueOnce("Busy")
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(null); }));
    render(<App />);
    const refresh = await screen.findByRole("button", { name: "刷新任务" });
    expect(screen.getByRole("status").textContent).toBe("状态未确认");
    expect(screen.getByRole("alert").textContent).toContain("读取任务失败");
    fireEvent.click(refresh);
    expect(screen.getByRole("status").textContent).toBe("正在同步");
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => finish());
    expect(screen.getByRole("status").textContent).toBe("空闲");
    expect(desktop.currentJob).toHaveBeenCalledTimes(2);
  });

  it("does not present the previous task as current after a failed request", async () => {
    vi.mocked(desktop.currentJob).mockResolvedValueOnce({ id: 7, state: "Succeeded", parent: null })
      .mockResolvedValueOnce({ id: 8, state: "Succeeded", parent: null });
    const start = vi.spyOn(desktop, "runMockTranscription").mockRejectedValueOnce("StorageFull");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "运行模拟转写" }));
    const refresh = await screen.findByRole("button", { name: "刷新任务" });
    expect(screen.getByRole("status").textContent).toBe("状态未确认");
    fireEvent.click(refresh);
    await screen.findByText("mock-main #8");
    expect(screen.getByRole("status").textContent).toContain("模拟完成");
    expect(start).toHaveBeenCalledTimes(1);
  });

  async function focusTaskRefresh() {
    render(<App />);
    const refresh = await screen.findByRole("button", { name: "刷新任务" });
    vi.spyOn(refresh.closest(".transcript-panel")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 480, 480));
    vi.spyOn(refresh, "getBoundingClientRect").mockReturnValue(new DOMRect(340, 80, 90, 38));
    refresh.focus();
    return refresh;
  }

  it("keeps a failed task refresh reachable from the keyboard without restarting the task", async () => {
    vi.mocked(desktop.currentJob).mockRejectedValueOnce("Busy").mockRejectedValueOnce("Busy");
    const refresh = await focusTaskRefresh();
    fireEvent.click(refresh);
    refresh.blur();
    await screen.findByRole("alert");
    expect(document.activeElement === refresh).toBe(true);
    fireEvent.click(refresh);
    await screen.findByText("空闲");
    expect(desktop.currentJob).toHaveBeenCalledTimes(3);
  });

  it("leaves focus in search when a task refresh fails late", async () => {
    let fail!: () => void;
    vi.mocked(desktop.currentJob).mockRejectedValueOnce("Busy")
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject("Busy"); }));
    const refresh = await focusTaskRefresh();
    fireEvent.click(refresh);
    const search = screen.getByRole("searchbox");
    search.focus();
    await act(async () => fail());
    await screen.findByRole("alert");
    expect(document.activeElement === search).toBe(true);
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

  it("keeps keyboard focus on a failed position retry", async () => {
    vi.mocked(desktop.saveSelection).mockRejectedValueOnce("StorageFull").mockRejectedValueOnce("StorageFull");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /第 2 行/ }));
    const retry = await screen.findByRole("button", { name: "重新保存" });
    retry.focus();
    fireEvent.click(retry);
    const next = await screen.findByRole("button", { name: "重新保存" });
    expect(document.activeElement === next).toBe(true);
    expect(desktop.saveSelection).toHaveBeenCalledTimes(2);
    fireEvent.click(next);
    await screen.findByText("位置已保存");
    expect(desktop.saveSelection).toHaveBeenLastCalledWith({ ...demoWorkspace.selection, lineId: 2 });
  });

  it("does not leave search when a position retry fails late", async () => {
    let fail!: () => void;
    vi.mocked(desktop.saveSelection).mockRejectedValueOnce("StorageFull")
      .mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = () => reject("Busy"); }));
    render(<App />);
    const search = await screen.findByRole("searchbox");
    fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
    const retry = await screen.findByRole("button", { name: "重新保存" });
    retry.focus();
    fireEvent.click(retry);
    await screen.findByText("正在保存位置…");
    search.focus();
    await act(async () => fail());
    await screen.findByRole("button", { name: "重新保存" });
    expect(document.activeElement === search).toBe(true);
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
  it("moves keyboard focus to the selected document when the follow-up shortcut disappears", async () => {
    const followUp = { ...demoWorkspace.documents[1], id: "follow-up" as const, label: "门诊复诊" };
    vi.mocked(desktop.loadDemoWorkspace).mockResolvedValue({
      ...demoWorkspace, documents: [...demoWorkspace.documents, followUp],
    });
    render(<App />);
    const shortcut = await screen.findByRole("button", { name: /打开门诊复诊样例/ });
    shortcut.focus();
    fireEvent.click(shortcut);
    await screen.findByText("位置已保存");
    expect(shortcut.hidden).toBe(true);
    const selected = screen.getByRole("option", { name: /门诊复诊/, selected: true });
    expect(document.activeElement === selected).toBe(true);
    expect(desktop.saveSelection).toHaveBeenCalledTimes(1);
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
