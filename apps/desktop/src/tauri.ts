import { invoke } from "@tauri-apps/api/core";
import type { DemoWorkspace, DocumentId, RuntimeStatus } from "./types";

export async function loadDemoWorkspace() {
  return invoke<DemoWorkspace>("load_demo_workspace");
}

export async function loadRuntimeStatus() {
  return invoke<RuntimeStatus>("runtime_status");
}

export async function runMockTranscription(documentId: DocumentId) {
  return invoke<string>("start_mock_transcription", { documentId });
}
