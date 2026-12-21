import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./App";

afterEach(cleanup);

describe("desktop review shell", () => {
  it("switches same-day documents with keyboard and keeps line identity scoped", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: "普通文档" })).toBeTruthy();
    expect(screen.getAllByText("演示甲：稍后复核。")).toHaveLength(2);

    fireEvent.keyDown(window, { key: "ArrowDown" });

    expect(await screen.findAllByRole("heading", { name: "特别录音" })).toHaveLength(2);
    expect(screen.getAllByText("演示乙：记录完成。")).toHaveLength(2);
    expect(screen.queryAllByText("演示甲：稍后复核。")).toHaveLength(0);
  });

  it("discards a delayed mock response after switching documents", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "运行模拟转写" }));
    fireEvent.keyDown(window, { key: "ArrowDown" });

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
    });

    expect(screen.getAllByRole("heading", { name: "特别录音" })).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toContain("切换文档，旧请求不会覆盖当前文档");
    expect(screen.getByRole("status").textContent).not.toContain("已完成");
  });
});
