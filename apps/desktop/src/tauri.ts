import { invoke, isTauri } from "@tauri-apps/api/core";
import type { DemoWorkspace, RuntimeStatus } from "./types";
import { demoWorkspace } from "./mockWorkspace";

export async function loadDemoWorkspace(): Promise<DemoWorkspace> {
  return isTauri() ? invoke<DemoWorkspace>("load_demo_workspace") : demoWorkspace;
}

export async function loadRuntimeStatus(): Promise<RuntimeStatus> {
  if (isTauri()) return invoke<RuntimeStatus>("runtime_status");
  return { mode: "mock", online: false, webview2Ready: true, host: "browser" };
}

export async function runMockTranscription(documentId: string): Promise<string> {
  return isTauri() ? invoke<string>("start_mock_transcription", { documentId }) : "browser-mock-" + documentId;
}
