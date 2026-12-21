import type { DemoWorkspace, DocumentId } from "./types";

export const demoWorkspace: DemoWorkspace = {
  date: "2030-01-02",
  source: "演示数据",
  documents: [
    {
      id: "main",
      label: "普通文档",
      kind: "普通文档",
      revision: 1,
      lines: [
        { id: 1, startMs: 0, endMs: 800, text: "演示甲：稍后复核。", speaker: "医生" },
        { id: 2, startMs: 800, endMs: 1600, text: "演示甲：保留问题。", speaker: "医生" },
      ],
    },
    {
      id: "special-demo",
      label: "特别录音",
      kind: "特别录音",
      revision: 1,
      lines: [{ id: 1, startMs: 0, endMs: 900, text: "演示乙：记录完成。", speaker: "医生" }],
    },
  ],
};

export function findDocument(id: DocumentId) {
  return demoWorkspace.documents.find((document) => document.id === id) ?? demoWorkspace.documents[0];
}
