export type DocumentId = "main" | "special-demo";

export type TranscriptLine = {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
};

export type DemoDocument = {
  id: DocumentId;
  label: string;
  revision: number;
  lines: TranscriptLine[];
};

export type DemoWorkspace = {
  date: string;
  documents: DemoDocument[];
  source: "演示数据";
  selection: Selection;
};

export type Selection = {
  date: string;
  documentId: DocumentId;
  revision: number;
  lineId: number;
};

export type Task = {
  id: number;
  parent: number | null;
  state: "Queued" | "Running" | "Succeeded" | "Failed" | "Interrupted" | "Cancelled";
};

export type RuntimeStatus = {
  mode: "mock";
  online: false;
  host: "tauri";
};
