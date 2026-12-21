import { useEffect, useRef, useState } from "react";
import { loadDemoWorkspace, loadRuntimeStatus, runMockTranscription } from "./tauri";
import type { DemoDocument, DemoWorkspace } from "./types";

export function App() {
  const [workspace, setWorkspace] = useState<DemoWorkspace | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [index, setIndex] = useState(0);
  const options = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    let active = true;
    Promise.all([loadDemoWorkspace(), loadRuntimeStatus()])
      .then(([data, runtime]) => {
        if (!active) return;
        if (runtime.mode !== "mock" || runtime.online !== false || runtime.host !== "tauri") {
          setLoadError(true);
          return;
        }
        setWorkspace(data);
      })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const count = workspace?.documents.length ?? 0;
    if (!count) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable]")) return;
      const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
      if (!forward && event.key !== "ArrowUp" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const next = (index + (forward ? 1 : -1) + count) % count;
      setIndex(next);
      options.current[next]?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, workspace]);

  if (loadError) return <div role="alert" className="fatal-state">无法加载演示工作区。请重启桌面应用后重试。</div>;
  if (!workspace) return <div className="loading-state">正在打开演示工作区…</div>;
  const selected = workspace.documents[index];
  if (!selected) return <div role="alert" className="loading-state">演示工作区暂无文档</div>;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div><p className="eyebrow">medPAstation</p><h1>临床复盘工作站</h1></div>
        <div className="topbar-meta">
          <span className="status-pill">离线</span>
          <span>{workspace.date} · {selected.label}</span>
        </div>
      </header>
      <div className="demo-banner">
        <strong>{workspace.source} / 模拟处理</strong>
        <span>使用虚构记录，未连接音频或转写模型。</span>
      </div>
      <section className="workspace-grid" aria-label="临床复盘工作区">
        <aside className="document-panel panel">
          <div className="panel-heading">
            <div><span className="section-kicker">日期</span><h2>{workspace.date}</h2></div>
            <span className="keyboard-hint">↑ ↓ 切换</span>
          </div>
          <div className="document-list" role="listbox" aria-label="文档列表">
            {workspace.documents.map((doc, i) => (
              <button key={doc.id} role="option" aria-selected={i === index} tabIndex={i === index ? 0 : -1}
                ref={(element) => { options.current[i] = element; }}
                className={i === index ? "document-card selected" : "document-card"}
                onClick={() => setIndex(i)}>
                <span className="document-title">{doc.label}</span>
                <span className="document-meta">{doc.lines.length} 行 · 修订 {doc.revision}</span>
              </button>
            ))}
          </div>
        </aside>
        {/* A new selection owns its line and task state, including when returning to a previous document. */}
        <DocumentReview key={[workspace.date, selected.id, selected.revision].join("/")} doc={selected} />
      </section>
      <footer className="footer-status">本地演示工作区 · Tauri 2</footer>
    </main>
  );
}

function DocumentReview({ doc }: { doc: DemoDocument }) {
  const [selected, setSelected] = useState(doc.lines[0]);
  const [job, setJob] = useState({ state: "空闲", message: "可以浏览演示数据" });
  const running = job.state === "运行中";

  async function startMockJob() {
    setJob({ state: "运行中", message: "正在请求模拟任务编号" });
    try {
      const id = await runMockTranscription(doc.id);
      setJob({ state: "已返回", message: "模拟任务编号 · " + id });
    } catch {
      setJob({ state: "失败", message: "模拟任务失败，可以重试" });
    }
  }

  return (
    <>
      <section className="transcript-panel panel">
        <div className="panel-heading">
          <div><span className="section-kicker">转写时间轴</span><h2>{doc.label}</h2></div>
          <button className="primary-button" onClick={startMockJob} disabled={running || !selected}>
            {running ? "处理中…" : "运行模拟转写"}
          </button>
        </div>
        <div className="job-status" role="status">
          <span className={job.state === "失败" ? "job-dot error" : "job-dot"} />
          <strong>{job.state}</strong><span>{job.message}</span>
        </div>
        <div className="transcript-list">
          {!selected && <p>当前文档暂无转写</p>}
          {doc.lines.map((line) => (
            <button key={line.id} onClick={() => setSelected(line)} aria-pressed={line.id === selected.id}
              className={line.id === selected.id ? "transcript-line active" : "transcript-line"}>
              <span className="timestamp">{formatTime(line.startMs)}</span>
              <span className="line-body">{line.text}</span>
              <span className="line-id">第 {line.id} 行</span>
            </button>
          ))}
        </div>
      </section>
      <aside className="review-panel panel">
        <div className="panel-heading">
          <div><span className="section-kicker">引用与核对</span><h2>当前原话</h2></div>
        </div>
        {selected ? (
          <div className="quote-card">
            <span className="quote-mark">“</span>
            <p>{selected.text}</p>
            <div className="quote-source">{doc.label} · 第 {selected.id} 行</div>
            <span className="quote-source">{formatTime(selected.startMs)} – {formatTime(selected.endMs)}</span>
          </div>
        ) : <p>暂无可定位原话</p>}
        <div className="review-item"><span>原文相符</span><strong>待核对</strong></div>
        <div className="review-item"><span>证据方向</span><strong>未评估</strong></div>
        <div className="review-item"><span>医生确认</span><strong>未确认</strong></div>
      </aside>
    </>
  );
}

function formatTime(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60000).toString().padStart(2, "0");
  const seconds = ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, "0");
  return minutes + ":" + seconds;
}
