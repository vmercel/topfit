// Hands-free turn taking. Pure logic, so it can be tested in Node without a microphone.
import type { AudioStats } from "./delivery";

export type EndpointState = "waiting" | "hearing" | "ended";

// Decides, from a stream of loudness readings, when the candidate has started and finished speaking.
// The noise floor is learned from the first half second and keeps adapting during silence,
// so a fan or street noise does not count as speech.
export class Endpointer {
  private floor = 0;
  private calib = 0;
  private calibN = 0;
  private speechMs = 0;
  private aboveMs = 0;
  private silenceMs = 0;
  private started = false;
  private last = -1;
  constructor(
    private opts = { endSilenceMs: 1500, minSpeechMs: 500, startMs: 150 },
  ) {}
  get threshold() {
    return Math.max(this.floor * 3, 0.012);
  }
  get heardSpeech() {
    return this.started;
  }
  update(rms: number, now: number): EndpointState {
    const dt = this.last < 0 ? 0 : Math.min(now - this.last, 250);
    this.last = now;
    // First 500 ms: learn the room noise.
    if (this.calib < 500) {
      this.calib += dt;
      this.calibN++;
      this.floor += (rms - this.floor) / this.calibN;
      return "waiting";
    }
    // Hysteresis: once speaking, only drop out below 70% of the start threshold.
    const t =
      this.started && this.silenceMs < 400
        ? this.threshold * 0.7
        : this.threshold;
    const loud = rms >= t;
    if (loud) {
      this.aboveMs += dt;
      this.silenceMs = 0;
      if (this.started) this.speechMs += dt;
      else if (this.aboveMs >= this.opts.startMs) {
        this.started = true;
        this.speechMs = this.aboveMs;
      }
    } else {
      this.aboveMs = 0;
      if (this.started) this.silenceMs += dt;
      else this.floor = this.floor * 0.98 + rms * 0.02;
    }
    if (
      this.started &&
      this.speechMs >= this.opts.minSpeechMs &&
      this.silenceMs >= this.opts.endSilenceMs
    )
      return "ended";
    return this.started ? "hearing" : "waiting";
  }
}

// Words that almost always mean the speaker is mid-sentence and will continue.
const CONTINUERS = new Set(
  "and but so because or the a an to of with that which then also where when if as for in on at by from like um uh er hmm plus however while since".split(
    " ",
  ),
);
export function looksIncomplete(text: string) {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  if (/(,|\u2026|\.\.\.|[-\u2013\u2014])$/.test(t)) return true;
  const last =
    t
      .replace(/[^a-z' ]+$/g, "")
      .split(/\s+/)
      .pop() ?? "";
  return CONTINUERS.has(last);
}

// Join two recordings of one answer. The gap between them counts as one long pause.
export function mergeAudio(
  a: AudioStats | null,
  b: AudioStats | null,
  gapSec = 1.5,
): AudioStats | null {
  if (!a || !b) return a ?? b;
  return {
    durationSec: a.durationSec + b.durationSec + gapSec,
    speakingSec: a.speakingSec + b.speakingSec,
    pauseCount: a.pauseCount + b.pauseCount + 1,
    longPauseCount: a.longPauseCount + b.longPauseCount + 1,
    longestPauseSec: Math.max(a.longestPauseSec, b.longestPauseSec, gapSec),
  };
}
