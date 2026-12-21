export type DocumentId = "main" | "special-demo";

export type TranscriptLine = {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
  speaker: string;
};

export type DemoDocument = {
  id: DocumentId;
  label: string;
  kind: "普通文档" | "特别录音";
  revision: number;
  lines: TranscriptLine[];
};

export type DemoWorkspace = {
  date: string;
  documents: DemoDocument[];
  source: "演示数据";
};

export type RuntimeStatus = {
  mode: "mock";
  online: false;
  webview2Ready: boolean;
  host: "tauri" | "browser";
};
