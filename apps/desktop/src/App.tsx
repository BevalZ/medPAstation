import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { loadDemoWorkspace, loadRuntimeStatus, saveReview, saveSelection } from "./tauri";
import { storageMessage, TaskPanel } from "./TaskPanel";
import { AudioTimeline, formatTime } from "./AudioTimeline";
import { Preview } from "./Preview";
import { ReviewEditor, ReviewSearch, reviewKey, type Draft } from "./Review";
import type { DemoWorkspace, Review, Selection } from "./types";

export function App() {
  const [workspace, setWorkspace] = useState<DemoWorkspace | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState<{ message: string; keyboardRetry: boolean } | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const [failedBookmark, setFailedBookmark] = useState<number | null>(null);
  const bookmark = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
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

  const select = useCallback((selection: Selection, keyboardRetry = false) => {
    const token = ++revision.current;
    setWorkspace((current) => current && { ...current, selection });
    setFailedBookmark(null);
    setSaveError(null);
    setSaving(true);
    // Keep writes in click order. Only the last requested position may change the indicator.
    saves.current = saves.current.then(async () => {
      if (token !== revision.current) return;
      try {
        await saveSelection(selection);
      } catch (reason) {
        if (token === revision.current) setSaveError({ message: storageMessage(reason), keyboardRetry });
      } finally {
        if (token === revision.current) setSaving(false);
      }
    });
  }, []);

  useLayoutEffect(() => {
    if (saveError?.keyboardRetry && document.activeElement === document.body) {
      retryButton.current?.focus({ preventScroll: true });
    }
  }, [saveError]);

  const focusShortcutTarget = useRef(false);
  useLayoutEffect(() => {
    if (!focusShortcutTarget.current) return;
    focusShortcutTarget.current = false;
    options.current[index]?.focus();
  }, [index]);

  const selectDocument = useCallback((next: number, fromKeyboardShortcut = false) => {
    const doc = workspace?.documents[next];
    if (!workspace || !doc || !doc.lines.length || next === index) return;
    focusShortcutTarget.current = fromKeyboardShortcut;
    select({ date: workspace.date, documentId: doc.id, revision: doc.revision, lineId: doc.lines[0].id });
  }, [index, workspace, select]);

  useLayoutEffect(() => {
    const group = bookmark.current;
    const panel = group?.parentElement;
    if (!failedBookmark || !group || !panel) return;
    if (document.activeElement !== document.body && !group.contains(document.activeElement)) return;
    if (group.getBoundingClientRect().top < panel.getBoundingClientRect().bottom) {
      group.scrollIntoView?.({ block: "nearest" });
    }
  }, [failedBookmark]);

  function openBookmark(file: File) {
    const request = ++fileRequest.current;
    setFailedBookmark(null);
    const token = revision.current;
    const current = () => request === fileRequest.current && token === revision.current;
    const invalid = () => {
      if (current()) setFailedBookmark(request);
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

  useLayoutEffect(() => {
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
  const selection = workspace.selection;
  const followUpIndex = workspace.documents.findIndex(item => item.id === "follow-up");
  const key = reviewKey(selection);
  const sourceKey = [workspace.date, doc.id, doc.revision].join("/");
  const saved = !saving && !saveError;

  function edit(draft?: Draft) {
    setDrafts(previous => {
      const next = { ...previous };
      if (draft) next[key] = draft;
      else delete next[key];
      return next;
    });
  }

  function commit(review: Review) {
    edit({ review, pending: true });
    // Serialize the review before any subsequent cursor change in the host.
    saves.current = saves.current.then(async () => {
      try {
        await saveReview(selection, review);
        setWorkspace(current => current && ({
          ...current,
          documents: current.documents.map(item => {
            if (current.date !== selection.date || item.id !== selection.documentId || item.revision !== selection.revision) return item;
            const lines = item.lines.map(line => line.id === selection.lineId ? { ...line, review } : line);
            return { ...item, lines };
          }),
        }));
        edit();
      } catch (reason) {
        edit({ review, error: storageMessage(reason) });
      }
    });
  }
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
        <span>演示转写为虚构文本。合成 WAV 只含提示音，用于核对时间区间。</span>
        <button className="text-button" hidden={followUpIndex < 0 || followUpIndex === index}
          onClick={event => selectDocument(followUpIndex, event.currentTarget.matches(":focus-visible"))}>
          打开门诊复诊样例 →
        </button>
      </div>
      <section className="workspace-grid" aria-label="临床复盘工作区">
        <aside className="document-panel panel">
          <div className="panel-heading">
            <div><span className="section-kicker">日期</span><h2>{workspace.date}</h2></div>
            <span className="keyboard-hint">↑ ↓ 切换</span>
          </div>
          <ReviewSearch workspace={workspace} select={select} drafts={drafts} />
          <div className="document-list" role="listbox" aria-label="文档列表">
            {workspace.documents.map((doc, i) => (
              <button key={doc.id} role="option" aria-selected={i === index} tabIndex={i === index ? 0 : -1}
                ref={(element) => { options.current[i] = element; }}
                className={i === index ? "document-card selected" : "document-card"}
                onClick={() => selectDocument(i)}>
                <span className="document-title">{doc.label}</span>
                <span className="document-meta">{doc.lines.length} 行 · 已确认 {doc.lines.filter(line => line.review.confirmed).length} 行 · 修订 {doc.revision}</span>
              </button>
            ))}
          </div>
          <div ref={bookmark}>
            <label className="bookmark">
              打开演示书签
              <input type="file" accept=".json" onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) openBookmark(file);
              }} />
            </label>
            {failedBookmark && <p key={failedBookmark} role="alert">书签无效或已过期，请选择当前演示工作区的 JSON 书签。</p>}
          </div>
        </aside>
        <section className="transcript-panel panel">
          <div className="panel-heading">
            <div><span className="section-kicker">转写时间轴</span><h2>{doc.label}</h2></div>
          </div>
          {saved ? (
            <TaskPanel key={sourceKey + "/" + workspace.selection.lineId} selection={workspace.selection} />
          ) : (
            <div className="task-panel">
              <div className="job-status" role="status">
                {saving ? "位置保存后将同步任务" : "请重新保存位置后再操作任务"}
              </div>
            </div>
          )}
          <AudioTimeline key={sourceKey} doc={doc} selection={workspace.selection} saved={saved} select={select} />
        </section>
        <aside key={key} className="review-panel panel">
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
          {selected && <ReviewEditor line={selected} draft={drafts[key]} saved={saved} edit={edit} commit={commit} />}
          {saved && <Preview label={doc.label} selection={workspace.selection} />}
        </aside>
      </section>
      <footer className="footer-status">
        {saveError ? <div role="alert">位置未保存。{saveError.message}
          <button ref={retryButton} onClick={event => select(workspace.selection, event.currentTarget.matches(":focus-visible"))}>
            重新保存
          </button>
        </div> : <span aria-live="polite">{saving ? "正在保存位置…" : "位置已保存"}</span>}
        {Object.keys(drafts).length > 0 && <span>有 {Object.keys(drafts).length} 行草稿，退出前请保存</span>}
        <span>本地演示工作区 · 逐行复盘</span>
      </footer>
    </main>
  );
}
