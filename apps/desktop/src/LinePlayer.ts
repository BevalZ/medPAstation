import type { TranscriptLine } from "./types";

// The host admits only tools/make_wav.py's mono 16 kHz, 16-bit PCM reference files.
export class LinePlayer {
  private readonly context = new AudioContext();
  private readonly buffer: AudioBuffer;
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offsetMs = 0;
  private frame = 0;
  private generation = 0;

  constructor(bytes: number[]) {
    const samples = new DataView(Uint8Array.from(bytes).buffer, 44);
    this.buffer = this.context.createBuffer(1, samples.byteLength / 2, 16000);
    const channel = this.buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) {
      channel[i] = samples.getInt16(i * 2, true) / 32768;
    }
  }

  private position() {
    return this.offsetMs + Math.round((this.context.currentTime - this.startedAt) * 1000);
  }

  stop() {
    this.generation++;
    cancelAnimationFrame(this.frame);
    const current = this.source;
    if (current) {
      this.source = null;
      current.onended = null;
      current.stop();
      current.disconnect();
    }
    return this.position();
  }

  async play(line: TranscriptLine, startMs: number, update: (ms: number, playing: boolean) => void) {
    this.stop();
    if (startMs < line.startMs || startMs >= line.endMs || line.endMs > this.buffer.duration * 1000) {
      throw new Error("InvalidInterval");
    }
    if (this.context.state !== "running") {
      const request = this.generation;
      try {
        await this.context.resume();
      } catch (error) {
        if (request !== this.generation) return;
        throw error;
      }
      if (request !== this.generation) return;
    }
    const node = this.context.createBufferSource();
    node.buffer = this.buffer;
    node.connect(this.context.destination);
    this.offsetMs = startMs;
    this.startedAt = this.context.currentTime;
    const tick = () => {
      if (this.source !== node) return;
      update(Math.min(this.position(), line.endMs), true);
      this.frame = requestAnimationFrame(tick);
    };
    node.onended = () => {
      if (this.source !== node) return;
      cancelAnimationFrame(this.frame);
      this.source = null;
      node.disconnect();
      update(line.endMs, false);
    };
    // Schedule the end on the audio clock, independently of UI refresh and background throttling.
    node.start(0, startMs / 1000, (line.endMs - startMs) / 1000);
    this.source = node;
    tick();
  }

  dispose() {
    this.stop();
    void this.context.close();
  }
}
