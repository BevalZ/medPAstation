import { useLayoutEffect, useRef, useState } from "react";
import type { DemoWorkspace, Review, Selection, TranscriptLine } from "./types";

export function reviewKey(selection: Selection) {
  return [selection.date, selection.documentId, selection.revision, selection.lineId].join("/");
}

export type Draft = { review: Review; pending?: boolean; error?: string };

type EditorProps = {
  line: TranscriptLine;
  draft?: Draft;
  saved: boolean;
  edit: (draft?: Draft) => void;
  commit: (review: Review) => void;
};

export function ReviewEditor({ line, draft, saved, edit, commit }: EditorProps) {
  const note = useRef<HTMLTextAreaElement>(null);
  const submitted = useRef<{ button: HTMLButtonElement; keyboard: boolean } | null>(null);
  const error = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (!submitted.current || draft?.pending) return;
    const { button, keyboard } = submitted.current;
    submitted.current = null;
    if (document.activeElement !== document.body && document.activeElement !== button) return;
    const panel = button.closest(".review-panel");
    if (!panel || button.getBoundingClientRect().top >= panel.getBoundingClientRect().bottom) return;
    if (error.current) {
      error.current.scrollIntoView?.({ block: "nearest" });
      if (keyboard) button.focus({ preventScroll: true });
    } else if (keyboard) {
      note.current?.focus();
    }
  }, [draft]);

  const value = draft?.review ?? line.review;
  const hasReview = value.note || value.confirmed || value.todo || value.evidence !== "Unassessed";
  function change(patch: Partial<Review>) {
    const review = { ...value, ...patch };
    const original = line.review;
    const unchanged = review.note === original.note && review.evidence === original.evidence &&
      review.confirmed === original.confirmed && review.todo === original.todo;
    edit(unchanged ? undefined : { review });
  }
  function discard() {
    edit();
    note.current?.focus();
  }
  return <section className="review-editor" aria-label="逐行复盘">
    <div className="citations">
      {line.citations.length === 0 && <span>本行没有演示引用</span>}
      {line.citations.map(({ quote, matched }) => (
        <div key={quote} className={matched ? "matched" : "disputed"}>
          {matched ? "原文相符" : "待核对"} · {quote}
        </div>
      ))}
    </div>
    <fieldset disabled={!saved || draft?.pending}>
      <label className="direction">证据方向
        <select value={value.evidence} onChange={event => change({ evidence: event.target.value as Review["evidence"] })}>
          <option value="Unassessed">未评估</option>
          <option value="Supports">支持</option>
          <option value="Against">反对</option>
          <option value="Unclear">不明确</option>
        </select>
      </label>
      <div className="flags">
        <label><input type="checkbox" checked={value.confirmed}
          onChange={event => change({ confirmed: event.target.checked })} />医生确认</label>
        <label><input type="checkbox" checked={value.todo}
          onChange={event => change({ todo: event.target.checked })} />加入待办</label>
      </div>
      <label htmlFor="review-note">人工批注</label>
      <textarea ref={note} id="review-note" rows={3} maxLength={500} value={value.note}
        placeholder="仅填写演示内容，最多 500 字" onChange={event => change({ note: event.target.value })} />
      <div className="review-actions">
        <button className="primary-button" disabled={!draft} onClick={event => {
          const button = event.currentTarget;
          submitted.current = { button, keyboard: button.matches(":focus-visible") };
          commit(value);
        }}>保存复盘</button>
        {draft && <button className="text-button" onClick={discard}>撤销修改</button>}
        <span aria-live="polite">{draft?.pending ? "保存中…" : draft ? "草稿未保存" : hasReview ? "复盘已保存" : ""}</span>
      </div>
    </fieldset>
    {draft?.error && <p ref={error} role="alert">复盘未保存。{draft.error}</p>}
  </section>;
}

type SearchProps = {
  workspace: DemoWorkspace;
  drafts: Record<string, Draft>;
  select: (selection: Selection) => void;
};

export function ReviewSearch({ workspace, drafts, select }: SearchProps) {
  const search = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  function clearSearch() {
    setQuery("");
    setFilter("");
    search.current?.focus();
  }

  const term = query.trim().toLowerCase();
  useLayoutEffect(() => {
    if (resultList.current) resultList.current.scrollTop = 0;
  }, [term, filter]);

  const rows = workspace.documents.flatMap(doc => doc.lines.map(line => ({
    doc, line, selection: { date: workspace.date, documentId: doc.id, revision: doc.revision, lineId: line.id },
  })));
  type Row = typeof rows[number];
  const filters = [
    { label: "待办", test: ({ line }: Row) => line.review.todo },
    { label: "引用疑点", test: ({ line }: Row) => line.citations.some(item => !item.matched) },
    { label: "已确认", test: ({ line }: Row) => line.review.confirmed },
    { label: "有批注", test: ({ line }: Row) => !!line.review.note.trim() },
    { label: "草稿", test: ({ selection }: Row) => !!drafts[reviewKey(selection)] },
  ];
  const active = filters.find(item => item.label === filter);
  const results = rows.filter(row => {
    if (active && !active.test(row)) return false;
    return !term || [row.line.text, row.line.review.note, row.doc.label].some(text => text.toLowerCase().includes(term));
  });
  return <section className="review-search" aria-label="当日复盘">
    <input ref={search} type="search" aria-label="搜索全文和批注" placeholder="搜索全文和批注" value={query}
      onChange={event => setQuery(event.target.value)} />
    <div className="filters">
      {filters.map(item => (
        <button key={item.label} aria-pressed={filter === item.label}
          onClick={() => setFilter(filter === item.label ? "" : item.label)}>
          {item.label} {rows.filter(item.test).length}
        </button>
      ))}
    </div>
    {(term || filter) && <div className="results">
      <div className="result-count">
        <span aria-live="polite">{results.length ? results.length + " 条结果" : "没有符合条件的记录"}</span>
        <button className="text-button" onClick={clearSearch}>清空</button>
      </div>
      <div ref={resultList} className="result-list">
        {results.map(({ doc, line, selection }) => (
          <button key={reviewKey(selection)} className="result" aria-current={reviewKey(selection) === reviewKey(workspace.selection)}
            onClick={() => select(selection)}>
            <strong>{doc.label} · 第 {line.id} 行</strong>
            <span>{line.text}</span>
            {line.review.note.trim() && <span className="result-note">批注 · {line.review.note}</span>}
          </button>
        ))}
      </div>
    </div>}
  </section>;
}
