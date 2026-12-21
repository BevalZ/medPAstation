import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("desktop review shell", () => {
  it("switches same-day documents with keyboard and keeps line identity scoped", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: "普通文档" })).toBeTruthy();
    expect(screen.getByText("演示甲：稍后复核。")).toBeTruthy();

    fireEvent.keyDown(window, { key: "ArrowDown" });

    expect(await screen.findByRole("heading", { name: "特别录音" })).toBeTruthy();
    expect(screen.getByText("演示乙：记录完成。")).toBeTruthy();
    expect(screen.queryByText("演示甲：稍后复核。")).toBeNull();
  });

  it("discards a delayed mock response after switching documents", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "运行模拟转写" }));
    fireEvent.keyDown(window, { key: "ArrowDown" });

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
    });

    expect(screen.getByRole("heading", { name: "特别录音" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("切换文档，旧请求不会覆盖当前文档");
    expect(screen.getByRole("status").textContent).not.toContain("已完成");
  });
});
