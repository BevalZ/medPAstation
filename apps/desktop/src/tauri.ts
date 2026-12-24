import { invoke } from "@tauri-apps/api/core";
import type { DemoWorkspace, Review, RuntimeStatus, Selection, Task } from "./types";

export async function loadDemoWorkspace() {
  return invoke<DemoWorkspace>("load_demo_workspace");
}

export async function loadRuntimeStatus() {
  return invoke<RuntimeStatus>("runtime_status");
}

export async function saveSelection(selection: Selection) {
  return invoke<void>("save_selection", { selection });
}

export function saveReview(selection: Selection, review: Review) {
  return invoke<void>("save_review", { selection, review });
}

export function importWav(selection: Selection, bytes: number[]) {
  return invoke<void>("import_demo_wav", { selection, bytes });
}

export function loadAudio(selection: Selection) {
  return invoke<number[] | null>("load_demo_audio", { selection });
}

export function previewDocument(selection: Selection) {
  return invoke<{ confirmed: number; review: number }>("preview_document", { selection });
}

export async function runMockTranscription(selection: Selection, parent: number | null) {
  return invoke<Task>("start_mock_transcription", { selection, parent });
}

export async function currentJob(selection: Selection) {
  return invoke<Task | null>("current_job", { selection });
}

export async function cancelMockTranscription(selection: Selection, id: number) {
  return invoke<Task>("cancel_mock_transcription", { selection, id });
}
