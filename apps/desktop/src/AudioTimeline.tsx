import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LinePlayer } from "./LinePlayer";
import { importWav, loadAudio } from "./tauri";
import { storageMessage } from "./TaskPanel";
import type { DemoDocument, Selection, TranscriptLine } from "./types";

export function formatTime(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60000).toString().padStart(2, "0");
  const seconds = ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, "0");
  return minutes + ":" + seconds;
}

type Props = {
  doc: DemoDocument;
  selection: Selection;
  saved: boolean;
  select: (selection: Selection) => void;
};

export function AudioTimeline({ doc, selection, saved, select }: Props) {
  const selected = doc.lines.find((line) => line.id === selection.lineId);
  const [audioState, setAudioState] = useState<number[] | null | "unavailable">();
  const bytes = audioState === "unavailable" ? null : audioState;
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [playback, setPlayback] = useState<"idle" | "preparing" | "playing">("idle");
  const preparing = playback === "preparing";
  const playing = playback === "playing";
  const [position, setPosition] = useState(selected?.startMs ?? 0);
  const input = useRef<HTMLInputElement>(null);
  const readAction = useRef<HTMLButtonElement>(null);
  const restoreActionFocus = useRef(false);
  const activeButton = useRef<HTMLButtonElement>(null);
  const player = useRef<LinePlayer | null>(null);
  const activeLine = useRef(selected?.id);
  const request = useRef(0);
  const tone = doc.id === "main" ? "440 Hz" : "660 Hz";
  const textOnly = doc.id === "follow-up";

  useLayoutEffect(() => {
    const button = activeButton.current;
    const list = button?.parentElement;
    if (!button || !list) return;
    button.scrollIntoView?.({ block: "nearest" });
    if (typeof ResizeObserver === "undefined") return;

    // Late task or audio controls can shrink the list. Keep only a previously visible row in view.
    let height = list.getBoundingClientRect().height;
    const observer = new ResizeObserver(() => {
      const bounds = list.getBoundingClientRect();
      const lost = height - bounds.height;
      height = bounds.height;
      if (lost <= 0 || (list.contains(document.activeElement) && document.activeElement !== button)) return;
      const row = button.getBoundingClientRect();
      const clipped = row.bottom - bounds.bottom;
      if (row.height <= height && clipped > 0 && clipped <= lost + 1) list.scrollTop += clipped;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [selection]);

  useLayoutEffect(() => () => {
    request.current++;
    player.current?.dispose();
    player.current = null;
  }, []);

  useLayoutEffect(() => {
    // A bookmark can also move the cursor without a click on the timeline.
    if (activeLine.current !== selected?.id) {
      activeLine.current = selected?.id;
      player.current?.stop();
      setPlayback("idle");
      setPosition(selected?.startMs ?? 0);
      // Playback errors belong to a line, while read and import errors belong to the document.
      if (bytes) setError("");
    }
  }, [selected, bytes]);

  useEffect(() => {
    if (textOnly || !saved || bytes !== undefined) return;
    let active = true;
    loadAudio(selection).then((audio) => {
      if (active) setAudioState(audio);
    }).catch((reason) => {
      if (active) {
        setAudioState("unavailable");
        setError("读取音频失败。" + storageMessage(reason));
      }
    });
    return () => { active = false; };
  }, [saved, bytes, selection, textOnly]);

  useLayoutEffect(() => {
    if (!restoreActionFocus.current || audioState === undefined || preparing) return;
    restoreActionFocus.current = false;
    if (document.activeElement === document.body) readAction.current?.focus();
  }, [audioState, playback]);

  async function importFile(file: File) {
    const token = ++request.current;
    setError("");
    setImporting(true);
    try {
      if (!file.name.toLowerCase().endsWith(".wav") || file.size !== 64044) throw "InvalidWav";
      const audio = Array.from(new Uint8Array(await file.arrayBuffer()));
      if (token !== request.current) return;
      await importWav(selection, audio);
      if (token === request.current) setAudioState(audio);
    } catch (reason) {
      if (token !== request.current) return;
      if (reason === "InvalidWav") setError("请选择本篇对应的 " + tone + " 合成 WAV。文件格式或内容不匹配。");
      else if (reason === "InvalidSelection") setError("当前位置已变化，请重新导入。");
      else setError("音频导入失败。" + storageMessage(reason));
    } finally {
      if (token === request.current) setImporting(false);
    }
  }

  async function play(line: TranscriptLine, from: number) {
    if (!bytes) return;
    setError("");
    activeLine.current = line.id;
    setPosition(from);
    setPlayback("preparing");
    try {
      player.current ??= new LinePlayer(bytes);
      await player.current.play(line, from, (ms, active) => {
        setPosition(ms);
        setPlayback(active ? "playing" : "idle");
      });
    } catch {
      player.current?.stop();
      setPlayback("idle");
      setError("无法回听该区间，请检查音频输出设备和时间范围。");
    }
  }

  function chooseLine(line: TranscriptLine) {
    if (preparing && line.id === activeLine.current) return;
    select({ ...selection, lineId: line.id });
    void play(line, line.startMs);
  }

  const paused = selected && position > selected.startMs && position < selected.endMs;
  const importStatus = audioState === null ? "尚未导入" : "导入状态未知";
  return (
    <>
      <div className="transcript-list">
        {!selected && <p>当前文档暂无转写</p>}
        {doc.lines.map((line) => (
          <button key={line.id} onClick={() => chooseLine(line)} aria-pressed={line.id === selected?.id}
            ref={line.id === selected?.id ? activeButton : undefined}
            className={line.id === selected?.id ? "transcript-line active" : "transcript-line"}>
            <span className="timestamp">{formatTime(line.startMs)}</span>
            <span className="line-body">
              <span>{line.text}</span>
              <span className="line-badges">
                {line.citations.some(item => !item.matched) && <span className="disputed">引用疑点</span>}
                {line.review.confirmed && <span>已确认</span>}
                {line.review.todo && <span>待办</span>}
                {line.review.note.trim() && <span>有批注</span>}
              </span>
            </span>
            <span className="line-id">第 {line.id} 行</span>
          </button>
        ))}
      </div>
      {textOnly ? <div className="text-only">文字样例 · 无配套音频</div> : <section aria-label="合成音频" className="audio-panel">
        {bytes && selected ? (
          <>
            <div className="audio-title">合成音 · {tone} · 第 {selected.id} 行</div>
            <div className="audio-controls">
              <button ref={readAction} className="primary-button" disabled={preparing} aria-busy={preparing} onClick={event => {
                if (playing && player.current) {
                  setPosition(Math.min(selected.endMs, player.current.stop()));
                  setPlayback("idle");
                } else {
                  restoreActionFocus.current = event.currentTarget.matches(":focus-visible");
                  void play(selected, paused ? position : selected.startMs);
                }
              }}>{preparing ? "准备回听…" : playing ? "暂停" : paused ? "继续回听" : "回听本行"}</button>
              <input type="range" aria-label="本行回听进度" min={selected.startMs} max={selected.endMs}
                value={position} onChange={(event) => {
                  const ms = event.currentTarget.valueAsNumber;
                  setPosition(ms);
                  if (playing && ms < selected.endMs) void play(selected, ms);
                  else if (playing || preparing) { player.current?.stop(); setPlayback("idle"); }
                }} />
            </div>
            <div className="audio-time">{formatTime(position)} / {formatTime(selected.endMs)}</div>
          </>
        ) : (
          <div className="audio-controls">
            <span>{!saved ? "请先保存当前位置" : bytes === undefined ? "正在读取音频…" : importStatus + " · " + tone}</span>
            {audioState === "unavailable" && saved && !importing && (
              <button ref={readAction} className="text-button" onClick={event => {
                restoreActionFocus.current = event.currentTarget.matches(":focus-visible");
                setError("");
                setAudioState(undefined);
              }}>重新读取</button>
            )}
            <input hidden type="file" ref={input} aria-label="选择合成 WAV" accept=".wav" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importFile(file);
            }} />
            <button ref={audioState === null ? readAction : undefined} className="secondary-button"
              disabled={!saved || bytes === undefined || importing}
              onClick={event => {
                restoreActionFocus.current = event.currentTarget.matches(":focus-visible");
                input.current?.click();
              }}>{importing ? "正在导入…" : "导入合成 WAV"}</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </section>}
    </>
  );
}
