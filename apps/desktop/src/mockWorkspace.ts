import type { DemoWorkspace, Review } from "./types";

const review: Review = { note: "", evidence: "Unassessed", confirmed: false, todo: false };

export const demoWorkspace: DemoWorkspace = {
  date: "2030-01-02",
  source: "演示数据",
  selection: { date: "2030-01-02", documentId: "main", revision: 1, lineId: 1 },
  documents: [
    {
      id: "main",
      label: "普通文档",
      revision: 1,
      lines: [
        { id: 1, startMs: 0, endMs: 800, text: "演示甲：稍后复核。", review,
          citations: [{ quote: "稍后复核", matched: true }, { quote: "记录完成", matched: false }] },
        { id: 2, startMs: 800, endMs: 1600, text: "演示甲：保留问题。", review, citations: [] },
      ],
    },
    {
      id: "special-demo",
      label: "特别录音",
      revision: 1,
      lines: [{ id: 1, startMs: 0, endMs: 900, text: "演示乙：记录完成。", review, citations: [] }],
    },
  ],
};
