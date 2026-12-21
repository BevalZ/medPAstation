import { useCallback, useEffect, useRef, useState } from "react";
import { loadDemoWorkspace, loadRuntimeStatus, saveSelection } from "./tauri";
import { storageMessage, TaskPanel } from "./TaskPanel";
import type { DemoWorkspace, Selection } from "./types";

export function App() {
  const [workspace, setWorkspace] = useState<DemoWorkspace | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [fileError, setFileError] = useState("");
  const [saving, setSaving] = useState(false);
  const saves = useRef(Promise.resolve());
  const revision = useRef(0);
  const fileRequest = useRef(0);
  const index = workspace?.documents.findIndex((doc) => doc.id === workspace.selection.documentId) ?? -1;
  const options = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    let active = true;
    Promise.all([loadDemoWorkspace(), loadRuntimeStatus()])
      .then(([data, runtime]) => {
        if (!active) return;
        if (runtime.mode !== "mock" || runtime.online !== false || runtime.host !== "tauri") {
          setLoadError("运行环境异常。");
          return;
        }
        setWorkspace(data);
      })
      .catch((reason) => { if (active) setLoadError(storageMessage(reason)); });
    return () => { active = false; };
  }, []);

  const select = useCallback((selection: Selection) => {
    const token = ++revision.current;
    setWorkspace((current) => current && { ...current, selection });
    setFileError("");
    setSaveError("");
    setSaving(true);
    // Keep writes in click order. Only the last requested position may change the indicator.
    saves.current = saves.current.then(async () => {
      if (token !== revision.current) return;
      try {
        await saveSelection(selection);
      } catch (reason) {
        if (token === revision.current) setSaveError(storageMessage(reason));
      } finally {
        if (token === revision.current) setSaving(false);
      }
    });
  }, []);

  const selectDocument = useCallback((next: number) => {
    const doc = workspace?.documents[next];
    if (!workspace || !doc || !doc.lines.length || next === index) return;
    select({ date: workspace.date, documentId: doc.id, revision: doc.revision, lineId: doc.lines[0].id });
  }, [index, workspace, select]);

  function openBookmark(file: File) {
    const request = ++fileRequest.current;
    const token = revision.current;
    const current = () => request === fileRequest.current && token === revision.current;
    const invalid = () => {
      if (current()) setFileError("书签无效或已过期，请选择当前演示工作区的 JSON 书签。");
    };
    if (!workspace || file.size > 1024 || !file.name.toLowerCase().endsWith(".json")) return invalid();
    const reader = new FileReader();
    reader.onerror = invalid;
    reader.onload = () => {
      if (!current()) return;
      try {
        const data = JSON.parse(String(reader.result));
        const doc = workspace.documents.find((item) => item.id === data.documentId);
        if (!doc || Object.keys(data).length !== 4 || data.date !== workspace.date ||
            data.revision !== doc.revision || !doc.lines.some((line) => line.id === data.lineId)) return invalid();
        select({ date: workspace.date, documentId: doc.id, revision: doc.revision, lineId: data.lineId });
      } catch { invalid(); }
    };
    reader.readAsText(file);
  }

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
      selectDocument(next);
      options.current[next]?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, workspace, selectDocument]);

  if (loadError) return <div role="alert" className="fatal-state">无法加载演示工作区。{loadError}</div>;
  if (!workspace) return <div className="loading-state">正在打开演示工作区…</div>;
  const doc = workspace.documents[index];
  if (!doc) return <div role="alert" className="loading-state">演示工作区暂无文档</div>;

  const selected = doc.lines.find((line) => line.id === workspace.selection.lineId);
  return (
    <main className="app-shell">
      <header className="topbar">
        <div><p className="eyebrow">medPAstation</p><h1>临床复盘工作站</h1></div>
        <div className="topbar-meta">
          <span className="status-pill">离线</span>
          <span>{workspace.date} · {doc.label}</span>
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
                onClick={() => selectDocument(i)}>
                <span className="document-title">{doc.label}</span>
                <span className="document-meta">{doc.lines.length} 行 · 修订 {doc.revision}</span>
              </button>
            ))}
          </div>
          <label className="bookmark">
            打开演示书签
            <input type="file" accept=".json" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) openBookmark(file);
            }} />
          </label>
          {fileError && <p role="alert">{fileError}</p>}
        </aside>
        <section className="transcript-panel panel">
          <div className="panel-heading">
            <div><span className="section-kicker">转写时间轴</span><h2>{doc.label}</h2></div>
          </div>
          <TaskPanel key={[workspace.date, doc.id, doc.revision].join("/")} documentId={doc.id} />
          <div className="transcript-list">
            {!selected && <p>当前文档暂无转写</p>}
            {doc.lines.map((line) => (
              <button key={line.id} onClick={() => select({ ...workspace.selection, lineId: line.id })} aria-pressed={line.id === selected?.id}
                className={line.id === selected?.id ? "transcript-line active" : "transcript-line"}>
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
      </section>
      <footer className="footer-status">
        {saveError ? <div role="alert">位置未保存。{saveError}
          <button onClick={() => select(workspace.selection)}>重新保存</button>
        </div> : <span aria-live="polite">{saving ? "正在保存位置…" : "位置已保存"}</span>}
        <span>本地演示工作区 · Tauri 2</span>
      </footer>
    </main>
  );
}

function formatTime(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60000).toString().padStart(2, "0");
  const seconds = ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, "0");
  return minutes + ":" + seconds;
}
