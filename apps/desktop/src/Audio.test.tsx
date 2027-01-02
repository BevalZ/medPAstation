import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { LinePlayer } from "./LinePlayer";
import { demoWorkspace } from "./mockWorkspace";
import * as desktop from "./tauri";

const start = vi.fn();
const stop = vi.fn();
let clock = 0;
const wav = Array.from(new Uint8Array(64044));

class TestContext {
  destination = {};
  state = "running";
  get currentTime() { return clock; }
  createBuffer() { return { getChannelData: () => new Float32Array(32000), duration: 2 }; }
  createBufferSource() { return { connect: vi.fn(), start, stop, disconnect: vi.fn() }; }
  async resume() {}
  async close() {}
}

beforeEach(() => {
  clock = 0;
  start.mockClear();
  stop.mockClear();
  vi.stubGlobal("AudioContext", TestContext);
  vi.spyOn(desktop, "loadDemoWorkspace").mockResolvedValue(demoWorkspace);
  vi.spyOn(desktop, "loadRuntimeStatus").mockResolvedValue({ mode: "mock", online: false, host: "tauri" });
  vi.spyOn(desktop, "currentJob").mockResolvedValue(null);
  vi.spyOn(desktop, "saveSelection").mockResolvedValue(undefined);
  vi.spyOn(desktop, "loadAudio").mockResolvedValue(null);
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("cancels pending playback before the output device is ready", async () => {
  let ready!: () => void;
  class SuspendedContext extends TestContext {
    state = "suspended";
    resume() { return new Promise<void>((resolve) => { ready = resolve; }); }
  }
  vi.stubGlobal("AudioContext", SuspendedContext);
  const player = new LinePlayer(wav);
  const update = vi.fn();
  const pending = player.play(demoWorkspace.documents[0].lines[0], 0, update);
  player.dispose();
  ready();
  await pending;
  expect(stop).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("distinguishes a failed audio read from a confirmed missing import", async () => {
  vi.mocked(desktop.loadAudio).mockRejectedValueOnce("InvalidSelection");
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toContain("读取音频失败");
  expect(screen.queryByText(/尚未导入/)).toBeNull();
  expect(screen.getByText("导入状态未知 · 440 Hz")).toBeTruthy();
  expect(screen.queryByRole("slider")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
  await screen.findByText("普通文档 · 第 2 行");
  expect(screen.getByRole("alert").textContent).toContain("读取音频失败");

  fireEvent.keyDown(window, { key: "ArrowDown" });
  await screen.findByText("尚未导入 · 660 Hz");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(desktop.loadAudio).toHaveBeenCalledTimes(2);
});

it("offers an in-place audio retry and restores playback without importing or moving", async () => {
  let finish!: (audio: number[]) => void;
  vi.mocked(desktop.loadAudio).mockRejectedValueOnce("InvalidSelection")
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const upload = vi.spyOn(desktop, "importWav").mockResolvedValue(undefined);
  render(<App />);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  expect(screen.getByText("正在读取音频…")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "重新读取" })).toBeNull();
  expect(screen.getByRole("button", { name: "导入合成 WAV" }).hasAttribute("disabled")).toBe(true);
  await act(async () => finish(wav));
  expect(screen.getByRole("button", { name: "回听本行" })).toBeTruthy();
  expect(desktop.loadAudio).toHaveBeenCalledTimes(2);
  expect(desktop.loadAudio).toHaveBeenLastCalledWith(demoWorkspace.selection);
  expect(upload).not.toHaveBeenCalled();
  expect(desktop.saveSelection).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
});

it("allows another audio retry after failure and stops offering it for a missing import", async () => {
  vi.mocked(desktop.loadAudio).mockRejectedValueOnce("InvalidSelection").mockRejectedValueOnce("InvalidSelection");
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "重新读取" }));
  expect((await screen.findByRole("alert")).textContent).toContain("读取音频失败");
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  await screen.findByText("尚未导入 · 440 Hz");
  expect(screen.queryByRole("button", { name: "重新读取" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(desktop.loadAudio).toHaveBeenCalledTimes(3);
});

it("ignores a late audio retry when a different document is selected", async () => {
  let finish!: (audio: number[]) => void;
  vi.mocked(desktop.loadAudio).mockRejectedValueOnce("InvalidSelection")
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "重新读取" }));
  fireEvent.keyDown(window, { key: "ArrowDown" });
  await screen.findByText("尚未导入 · 660 Hz");
  await act(async () => finish(wav));
  expect(screen.getByText("尚未导入 · 660 Hz")).toBeTruthy();
  expect(screen.queryByRole("slider")).toBeNull();
});

it.each(["keyboard", "moved", "pointer"])("handles %s focus on successful WAV import", async mode => {
  let finish!: () => void;
  const upload = vi.spyOn(desktop, "importWav").mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<App />);
  const button = await screen.findByRole("button", { name: "导入合成 WAV" });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  if (mode !== "pointer") button.focus();
  fireEvent.click(button, { detail: mode === "pointer" ? 1 : 0 });
  const file = new File([new Uint8Array(wav)], "demo.wav");
  fireEvent.change(screen.getByLabelText("选择合成 WAV"), { target: { files: [file] } });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  const search = screen.getByRole("searchbox");
  if (mode === "moved") search.focus();
  await act(async () => finish());
  const play = screen.getByRole("button", { name: "回听本行" });
  expect(document.activeElement).toBe(mode === "keyboard" ? play : mode === "moved" ? search : document.body);
  expect(start).not.toHaveBeenCalled();
});

it("imports bytes without a path, plays only the second interval and stops on document switch", async () => {
  const upload = vi.spyOn(desktop, "importWav").mockResolvedValue(undefined);
  render(<App />);
  const input = await screen.findByLabelText("选择合成 WAV");
  const file = new File([new Uint8Array(wav)], "private.wav");
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByRole("button", { name: "回听本行" });
  expect(upload).toHaveBeenCalledWith(demoWorkspace.selection, wav);
  fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
  await waitFor(() => expect(start).toHaveBeenCalledWith(0, 0.8, 0.8));
  fireEvent.keyDown(window, { key: "ArrowDown" });
  expect(stop).toHaveBeenCalled();
  await screen.findByText(/尚未导入/);
  expect(screen.queryByRole("button", { name: "回听本行" })).toBeNull();
  expect(screen.queryByText(/private/)).toBeNull();
});

function delayedOutput() {
  const pending: Array<() => void> = [];
  vi.stubGlobal("AudioContext", class extends TestContext {
    state = "suspended";
    resume() {
      return new Promise<void>(resolve => pending.push(() => {
        this.state = "running";
        resolve();
      }));
    }
  });
  vi.mocked(desktop.loadAudio).mockResolvedValue(wav);
  return pending;
}

it("prevents repeat starts while preparing and enables pause when playback starts", async () => {
  const pending = delayedOutput();
  render(<App />);
  const play = await screen.findByRole("button", { name: "回听本行" });
  fireEvent.click(play);
  fireEvent.click(play);
  fireEvent.click(screen.getByRole("button", { name: /第 1 行/, pressed: true }));
  expect(pending).toHaveLength(1);
  expect(play.textContent).toBe("准备回听…");
  expect(play.getAttribute("aria-busy")).toBe("true");
  expect(play.hasAttribute("disabled")).toBe(true);
  expect(start).not.toHaveBeenCalled();
  await act(async () => pending[0]());
  expect(play.textContent).toBe("暂停");
  expect(play.hasAttribute("disabled")).toBe(false);
  expect(play.getAttribute("aria-busy")).toBe("false");
  expect(start).toHaveBeenCalledExactlyOnceWith(0, 0, 0.8);
});

it("keeps preparing the new line when the previous output request finishes", async () => {
  const pending = delayedOutput();
  render(<App />);
  const play = await screen.findByRole("button", { name: "回听本行" });
  fireEvent.click(play);
  fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
  await act(async () => pending[0]());
  expect(play.textContent).toBe("准备回听…");
  expect(start).not.toHaveBeenCalled();
  await act(async () => pending[1]());
  expect(start).toHaveBeenCalledExactlyOnceWith(0, 0.8, 0.8);
  expect(play.textContent).toBe("暂停");
});

it("cancels pending playback when seeking and keeps the chosen position", async () => {
  const pending = delayedOutput();
  render(<App />);
  const play = await screen.findByRole("button", { name: "回听本行" });
  fireEvent.click(play);
  fireEvent.change(screen.getByRole("slider"), { target: { value: "300" } });
  await act(async () => pending[0]());
  expect(start).not.toHaveBeenCalled();
  expect(play.textContent).toBe("继续回听");
  fireEvent.click(play);
  expect(start).toHaveBeenCalledExactlyOnceWith(0, 0.3, 0.5);
});

it("shows the selected line's start while playback is pending and after it fails", async () => {
  let fail!: () => void;
  vi.stubGlobal("AudioContext", class extends TestContext {
    state = "suspended";
    resume() { return new Promise<void>((_, reject) => { fail = () => reject(new Error()); }); }
  });
  vi.mocked(desktop.loadAudio).mockResolvedValue(wav);
  render(<App />);
  await screen.findByRole("button", { name: "回听本行" });
  fireEvent.click(screen.getByRole("button", { name: /第 2 行/ }));
  expect(screen.getByLabelText("合成音频").textContent).toContain("00:00.800 / 00:01.600");
  expect(screen.getByRole("button", { name: "准备回听…" }).hasAttribute("disabled")).toBe(true);
  await act(async () => fail());
  expect(screen.getByRole("button", { name: "回听本行" }).hasAttribute("disabled")).toBe(false);
  expect(screen.getByRole("alert").textContent).toContain("无法回听该区间");
  expect(screen.getByLabelText("合成音频").textContent).toContain("00:00.800 / 00:01.600");
  expect(start).not.toHaveBeenCalled();
});

it("clears a playback error when a search result selects another line without playing it", async () => {
  vi.spyOn(TestContext.prototype, "createBufferSource").mockImplementationOnce(() => { throw new Error(); });
  vi.mocked(desktop.loadAudio).mockResolvedValue(wav);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "回听本行" }));
  expect((await screen.findByRole("alert")).textContent).toContain("无法回听该区间");

  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "保留问题" } });
  fireEvent.click(screen.getByRole("button", { name: /普通文档 · 第 2 行/ }));
  await screen.findByText("合成音 · 440 Hz · 第 2 行");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(start).not.toHaveBeenCalled();
});

it("pauses, seeks and resumes within the selected line", async () => {
  vi.mocked(desktop.loadAudio).mockResolvedValue(wav);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "回听本行" }));
  await waitFor(() => expect(start).toHaveBeenCalledWith(0, 0, 0.8));
  clock = 0.2;
  fireEvent.click(screen.getByRole("button", { name: "暂停" }));
  expect(stop).toHaveBeenCalled();
  fireEvent.change(screen.getByRole("slider"), { target: { value: "500" } });
  fireEvent.click(screen.getByRole("button", { name: "继续回听" }));
  await waitFor(() => expect(start).toHaveBeenLastCalledWith(0, 0.5, 0.3));
});

it("keeps a visible line in a shrinking timeline without following one scrolled away", async () => {
  let resize = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  render(<App />);
  const line = await screen.findByRole("button", { name: /第 1 行/, pressed: true });
  const list = line.parentElement!;
  const bounds = vi.spyOn(list, "getBoundingClientRect");
  const row = vi.spyOn(line, "getBoundingClientRect");
  bounds.mockReturnValue(new DOMRect(0, 100, 400, 240));
  row.mockReturnValue(new DOMRect(0, 280, 400, 60));
  resize();
  bounds.mockReturnValue(new DOMRect(0, 100, 400, 180));
  resize();
  expect(list.scrollTop).toBe(60);
  list.scrollTop = 0;
  bounds.mockReturnValue(new DOMRect(0, 100, 400, 140));
  resize();
  expect(list.scrollTop).toBe(0);
  expect(desktop.saveSelection).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
});

it("shows a single pending preview and clears its error while retrying", async () => {
  let finish!: (counts: { confirmed: number; review: number }) => void;
  const preview = vi.spyOn(desktop, "previewDocument").mockRejectedValueOnce("Busy")
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<App />);
  const button = await screen.findByRole("button", { name: "导出预览" });
  fireEvent.click(button);
  await screen.findByRole("alert");
  fireEvent.click(button);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(button.textContent).toBe("正在加载预览…");
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(button);
  expect(preview).toHaveBeenCalledTimes(2);
  await act(async () => finish({ confirmed: 1, review: 1 }));
  expect(button.getAttribute("aria-busy")).toBe("false");
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("原文相符 1 条 · 待核对 1 条")).toBeTruthy();
});

it("discards an old audio load and a delayed preview after switching documents", async () => {
  let finish!: (value: number[]) => void;
  let preview!: (value: { confirmed: number; review: number }) => void;
  vi.mocked(desktop.loadAudio).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  vi.spyOn(desktop, "previewDocument").mockReturnValueOnce(new Promise((resolve) => { preview = resolve; }))
    .mockResolvedValue({ confirmed: 1, review: 0 });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "导出预览" }));
  fireEvent.keyDown(window, { key: "ArrowDown" });
  await act(async () => { finish(wav); preview({ confirmed: 1, review: 1 }); });
  expect(screen.queryByRole("button", { name: "回听本行" })).toBeNull();
  expect(screen.queryByText(/待核对 1 条/)).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "导出预览" }));
  await screen.findByText(/待核对 0 条/);
  expect(desktop.previewDocument).toHaveBeenLastCalledWith({ ...demoWorkspace.selection, documentId: "special-demo" });
});

it("keeps the transcript available after a rejected import", async () => {
  vi.spyOn(desktop, "importWav").mockRejectedValue("InvalidWav");
  render(<App />);
  const input = await screen.findByLabelText("选择合成 WAV");
  const file = new File([new Uint8Array(wav)], "wrong.wav");
  fireEvent.change(input, { target: { files: [file] } });
  expect((await screen.findByRole("alert")).textContent).toContain("合成 WAV");
  expect(screen.getByText("普通文档 · 第 1 行")).toBeTruthy();
  expect(screen.queryByRole("slider")).toBeNull();
});
