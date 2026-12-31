import { useLayoutEffect, useRef, useState } from "react";
import { previewDocument } from "./tauri";
import type { Selection } from "./types";

export function Preview({ label, selection }: { label: string; selection: Selection }) {
  const section = useRef<HTMLElement>(null);
  const keyboardTrigger = useRef<HTMLButtonElement | null>(null);
  const [counts, setCounts] = useState<{ confirmed: number; review: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    const preview = section.current;
    const panel = preview?.parentElement;
    if (!preview || !panel || (!counts && !failed)) return;
    // A slow response must not move someone who resumed editing or scrolled away.
    if (document.activeElement !== document.body && !preview.contains(document.activeElement)) return;
    if (preview.getBoundingClientRect().top >= panel.getBoundingClientRect().bottom) return;
    preview.scrollIntoView({ block: "nearest" });
    keyboardTrigger.current?.focus({ preventScroll: true });
  }, [counts, failed]);

  async function toggle(button: HTMLButtonElement) {
    if (counts) {
      setCounts(null);
      return;
    }
    keyboardTrigger.current = button.matches(":focus-visible") ? button : null;
    setLoading(true);
    setFailed(false);
    try {
      setCounts(await previewDocument(selection));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="preview" ref={section}>
      <button className="secondary-button" onClick={event => toggle(event.currentTarget)} disabled={loading}
        aria-busy={loading} aria-expanded={!!counts}>
        {loading ? "正在加载预览…" : counts ? "收起预览" : "导出预览"}
      </button>
      {failed && <p role="alert">无法预览，请核对当前文档和修订后重试。</p>}
      {counts && <div className="preview-body">
        <strong>{label} · 修订 {selection.revision}</strong>
        <p>原文相符 {counts.confirmed} 条 · 待核对 {counts.review} 条</p>
        <p>仅预览本篇引用计数。排除音频、原话、全文和原始 JSON。未生成分享文件。</p>
      </div>}
    </section>
  );
}
