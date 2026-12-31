import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cancelMockTranscription, currentJob, runMockTranscription } from "./tauri";
import type { Selection, Task } from "./types";

const labels = {
  Queued: "排队中", Running: "运行中", Succeeded: "模拟完成",
  Failed: "失败", Interrupted: "已中断", Cancelled: "已取消",
};

export function storageMessage(error: unknown) {
  switch (error) {
    case "Busy": return "另一个窗口正在使用演示工作区。请先关闭该窗口，再重新打开应用。";
    case "StorageFull": return "磁盘空间不足，请释放空间后重试。";
    case "PermissionDenied": return "没有演示目录的读写权限，请检查权限后重试。";
    case "InvalidManifest": return "演示清单损坏或版本不兼容，已保留原文件。";
    case "InvalidSelection": return "当前位置已变化，请重新选择文档或转写行。";
    case "JournalFull": return "演示日志已达容量上限。";
    default: return "请检查本地演示目录后重试。";
  }
}

export function TaskPanel({ selection }: { selection: Selection }) {
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  const keyboardTrigger = useRef<HTMLButtonElement | null>(null);
  const running = task?.state === "Running" || task?.state === "Queued";
  const retry = task && ["Failed", "Interrupted", "Cancelled"].includes(task.state);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const result = await currentJob(selection);
        if (active) setTask(result);
      } catch (reason) {
        if (active) setError("读取任务失败。" + storageMessage(reason));
      } finally {
        if (active) setPending(false);
      }
    }
    void refresh();
    return () => { active = false; };
  }, [selection]);

  useEffect(() => {
    if (!running || pending || error) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await currentJob(selection);
        if (active) setTask(result);
      } catch (reason) {
        if (active) setError("同步任务失败。" + storageMessage(reason));
      }
    }, 500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [selection, task, running, pending, error]);

  useLayoutEffect(() => {
    if (pending) return;
    const button = keyboardTrigger.current;
    keyboardTrigger.current = null;
    if (!error || !button || document.activeElement !== document.body) return;
    const panel = button.closest(".transcript-panel");
    if (!panel) return;
    const bounds = panel.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    if (rect.bottom > bounds.top && rect.top < bounds.bottom) button.focus({ preventScroll: true });
  }, [pending, error]);

  async function update(button: HTMLButtonElement) {
    keyboardTrigger.current = button.matches(":focus-visible") ? button : null;
    setPending(true);
    try {
      let result: Task | null;
      if (error) result = await currentJob(selection);
      else if (running && task) result = await cancelMockTranscription(selection, task.id);
      else result = await runMockTranscription(selection, retry ? task.id : null);
      setTask(result);
      setError("");
    } catch (reason) {
      setError("任务状态未确认。" + storageMessage(reason));
    } finally {
      setPending(false);
    }
  }

  let action = "运行模拟转写";
  if (retry) action = "重试模拟转写";
  if (running) action = "取消任务";
  if (error) action = "刷新任务";
  const status = error ? "状态未确认" : task ? labels[task.state] : "空闲";
  const failed = error || task?.state === "Failed";
  return (
    <div className="task-panel">
      <div className="job-status" role="status">
        <span className={pending ? "job-dot pending" : failed ? "job-dot error" : "job-dot"} />
        <strong>{pending ? "正在同步" : status}</strong>
        {!error && task && <span>mock-{selection.documentId} #{task.id}{task.parent && " · 重试自 #" + task.parent}</span>}
      </div>
      <button className="primary-button" onClick={event => update(event.currentTarget)} disabled={pending}>
        {pending ? "同步中…" : action}
      </button>
      {!pending && error && <div role="alert">{error}</div>}
    </div>
  );
}
