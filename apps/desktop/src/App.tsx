import { useEffect, useMemo, useRef, useState } from "react";
import { findDocument } from "./mockWorkspace";
import { loadDemoWorkspace, loadRuntimeStatus, runMockTranscription } from "./tauri";
import type { DemoDocument, DemoWorkspace, DocumentId, RuntimeStatus } from "./types";

export function App() {
  const [workspace, setWorkspace] = useState<DemoWorkspace | null>(null);
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [selectedId, setSelectedId] = useState<DocumentId>("main");
  const [selectedLineId, setSelectedLineId] = useState(1);
  const [jobState, setJobState] = useState("空闲");
  const [jobMessage, setJobMessage] = useState("可以浏览演示数据");
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestVersion = useRef(0);

  useEffect(() => {
    Promise.all([loadDemoWorkspace(), loadRuntimeStatus()])
      .then(([loadedWorkspace, loadedRuntime]) => { setWorkspace(loadedWorkspace); setRuntime(loadedRuntime); })
      .catch(() => setLoadError("无法加载演示工作区。请重启应用后重试。"));
  }, []);

  const selectedDocument = useMemo<DemoDocument>(() => workspace?.documents.find((document) => document.id === selectedId) ?? findDocument(selectedId), [selectedId, workspace]);

  useEffect(() => { setSelectedLineId(selectedDocument.lines[0]?.id ?? 1); }, [selectedDocument]);

  useEffect(() => {
    function switchDocument(direction: 1 | -1) {
      const documents = workspace?.documents ?? [];
      if (!documents.length) return;
      const current = documents.findIndex((document) => document.id === selectedId);
      const next = (current + direction + documents.length) % documents.length;
      requestVersion.current += 1;
      setSelectedId(documents[next].id);
      setJobState("空闲");
      setJobMessage("已切换文档，旧请求不会覆盖当前文档");
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") { event.preventDefault(); switchDocument(1); }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") { event.preventDefault(); switchDocument(-1); }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId, workspace]);

  async function startMockJob() {
    const version = ++requestVersion.current;
    const documentAtStart = selectedId;
    setJobState("运行中");
    setJobMessage("模拟处理中，切换文档后该结果会失效");
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 450));
      const jobId = await runMockTranscription(documentAtStart);
      if (version !== requestVersion.current || documentAtStart !== selectedId) return;
      setJobState("已完成");
      setJobMessage("模拟任务 " + jobId + " 已完成，未写入真实数据");
    } catch {
      if (version === requestVersion.current) { setJobState("失败"); setJobMessage("模拟任务失败，可以重试"); }
    }
  }

  function selectDocument(id: DocumentId) {
    requestVersion.current += 1;
    setSelectedId(id);
    setJobState("空闲");
    setJobMessage("已切换文档，旧请求不会覆盖当前文档");
  }

  if (loadError) return <div className="fatal-state">{loadError}</div>;
  if (!workspace || !runtime) return <div className="loading-state">正在打开演示工作区…</div>;

  return <main className="app-shell">
    <header className="topbar"><div><p className="eyebrow">medPAstation</p><h1>临床复盘工作站</h1></div><div className="topbar-meta"><span className="status-pill">离线</span><span>{workspace.source}</span><span>{workspace.date}</span></div></header>
    <div className="demo-banner"><strong>演示数据 / 模拟处理</strong><span>当前内容为虚构夹具，不代表真实临床记录。</span>{runtime.host === "browser" && <span>浏览器预览模式，桌面命令未连接。</span>}<span className="warning">Windows 版需要 WebView2 Runtime，安装包附带离线安装器。</span></div>
    <section className="workspace-grid" aria-label="临床复盘工作区">
      <aside className="document-panel panel"><div className="panel-heading"><div><span className="section-kicker">日期</span><h2>{workspace.date}</h2></div><span className="keyboard-hint">↑ ↓ 切换</span></div><div className="document-list" role="listbox" aria-label="文档列表">{workspace.documents.map((document) => <button className={"document-card " + (document.id === selectedId ? "selected" : "")} key={document.id} onClick={() => selectDocument(document.id)} role="option" aria-selected={document.id === selectedId}><span className="document-title">{document.label}</span><span className="document-meta">{document.kind} · 修订 {document.revision}</span></button>)}</div><div className="panel-note">普通文档与特别录音保持独立。</div></aside>
      <section className="transcript-panel panel"><div className="panel-heading"><div><span className="section-kicker">转写时间轴</span><h2>{selectedDocument.label}</h2></div><button className="primary-button" onClick={startMockJob}>{jobState === "运行中" ? "处理中…" : "运行模拟转写"}</button></div><div className="job-status" role="status"><span className={"job-dot " + (jobState === "失败" ? "error" : "")} /><strong>{jobState}</strong><span>{jobMessage}</span></div><div className="transcript-list">{selectedDocument.lines.map((line) => <button className={"transcript-line " + (line.id === selectedLineId ? "active" : "")} key={line.id} onClick={() => setSelectedLineId(line.id)}><span className="timestamp">{formatTime(line.startMs)}</span><span className="line-body"><span className="speaker">{line.speaker}</span>{line.text}</span><span className="line-id">第 {line.id} 行</span></button>)}</div></section>
      <aside className="review-panel panel"><div className="panel-heading"><div><span className="section-kicker">引用与核对</span><h2>当前原话</h2></div><span className="review-state">待核对</span></div><div className="quote-card"><span className="quote-mark">“</span><p>{selectedDocument.lines.find((line) => line.id === selectedLineId)?.text ?? "未选择原话"}</p><span className="quote-source">{selectedDocument.label} · 第 {selectedLineId} 行</span></div><div className="review-item"><span>原话匹配</span><strong>待人工核对</strong></div><div className="review-item"><span>医生确认</span><strong>未确认</strong></div><div className="review-item"><span>音频定位</span><strong>演示未连接</strong></div><button className="secondary-button" onClick={() => setJobMessage("导出预览仅统计当前文档，不会实际分享")}>查看导出预览</button></aside>
    </section>
    <footer className="footer-status"><span>状态：{jobState}</span><span>工作区：本地演示</span><span>宿主：{runtime.host === "tauri" ? "Tauri 2" : "浏览器预览"}</span></footer>
  </main>;
}

function formatTime(milliseconds: number) { return "00:" + Math.floor(milliseconds / 1000).toString().padStart(2, "0"); }
