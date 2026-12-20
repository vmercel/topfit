// Speaking delivery measurement. Everything here is pure so it can be tested in Node.
// Audio numbers come from the browser (it is the only place that has the recording);
// text numbers (words, fillers, repeats) are always recomputed on the server from the
// transcript, so a client cannot inflate them.
import { LEVEL_CONFIG, type Level } from "./levels";

export type AudioStats = {
  durationSec: number; // length of the recording
  speakingSec: number; // time with speech energy
  pauseCount: number; // silences of 0.7 s or more between speech
  longPauseCount: number; // silences of 1.5 s or more
  longestPauseSec: number;
};

export type DeliveryMetrics = {
  words: number;
  durationSec: number;
  wpm: number;
  speakingRatio: number; // speaking time / total time
  fillerCount: number;
  fillerPer100: number;
  topFillers: { word: string; count: number }[];
  repeatCount: number;
  repeatsPer100: number;
  pauseCount: number;
  longPauseCount: number;
  longestPauseSec: number;
  avgSentenceWords: number;
};

const FILLERS: [string, RegExp][] = [
  ["um", /\b(?:um+|umm+|erm+)\b/g],
  ["uh", /\b(?:uh+|uhh+|er|ah+)\b/g],
  ["hmm", /\bhm+\b/g],
  ["you know", /\byou know\b/g],
  ["I mean", /\bi mean\b/g],
  ["sort of / kind of", /\b(?:sort of|kind of)\b/g],
  ["basically", /\bbasically\b/g],
  ["literally", /\bliterally\b/g],
  ["like (filler)", /(?:,|\.\.\.|\u2026)\s*like\b|\blike,\s/g],
];

export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+(?:['\u2019-][a-z0-9]+)*/g) ?? [];
}

// Frame energies (RMS per 50 ms frame) to pause statistics.
export function statsFromFrames(
  frames: number[],
  frameSec: number,
): AudioStats {
  const total = frames.length * frameSec;
  if (frames.length < 10)
    return {
      durationSec: total,
      speakingSec: total,
      pauseCount: 0,
      longPauseCount: 0,
      longestPauseSec: 0,
    };
  const sorted = [...frames].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const peak = sorted[Math.floor(sorted.length * 0.95)];
  // Speech threshold sits well above the noise floor and well below the loud parts.
  const threshold = Math.max(floor * 3, peak * 0.08, 0.004);
  const speech = frames.map((f) => f >= threshold);
  const first = speech.indexOf(true);
  const last = speech.lastIndexOf(true);
  if (first < 0)
    return {
      durationSec: total,
      speakingSec: 0,
      pauseCount: 0,
      longPauseCount: 0,
      longestPauseSec: 0,
    };
  let speaking = 0;
  let run = 0;
  let pauseCount = 0;
  let longPauseCount = 0;
  let longest = 0;
  const closeRun = () => {
    const sec = run * frameSec;
    if (sec >= 0.7) pauseCount++;
    if (sec >= 1.5) longPauseCount++;
    if (sec > longest) longest = sec;
    run = 0;
  };
  for (let i = first; i <= last; i++) {
    if (speech[i]) {
      speaking += frameSec;
      if (run) closeRun();
    } else run++;
  }
  return {
    durationSec: total,
    speakingSec: speaking,
    pauseCount,
    longPauseCount,
    longestPauseSec: Math.round(longest * 10) / 10,
  };
}

// Browser only: decode a recording and measure it. Returns null if it cannot be decoded.
export async function analyzeAudio(blob: Blob): Promise<AudioStats | null> {
  try {
    const Ctx =
      typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext
        : null;
    if (!Ctx) return null;
    const ctx = new Ctx();
    try {
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      const data = buffer.getChannelData(0);
      const frameLen = Math.max(1, Math.round(buffer.sampleRate * 0.05));
      const frames: number[] = [];
      for (let i = 0; i + frameLen <= data.length; i += frameLen) {
        let sum = 0;
        for (let j = 0; j < frameLen; j++) sum += data[i + j] * data[i + j];
        frames.push(Math.sqrt(sum / frameLen));
      }
      const stats = statsFromFrames(frames, 0.05);
      return {
        ...stats,
        durationSec: Math.round(buffer.duration * 10) / 10,
        speakingSec: Math.round(stats.speakingSec * 10) / 10,
      };
    } finally {
      void ctx.close();
    }
  } catch {
    return null;
  }
}

export function textMetrics(text: string) {
  const lower = text.toLowerCase();
  const words = wordsOf(lower);
  const counts: Record<string, number> = {};
  let fillerCount = 0;
  for (const [name, re] of FILLERS) {
    const n = (lower.match(re) ?? []).length;
    if (n) {
      counts[name] = n;
      fillerCount += n;
    }
  }
  let repeatCount = 0;
  for (let i = 1; i < words.length; i++)
    if (words[i] === words[i - 1] && (words[i].length > 1 || words[i] === "i"))
      repeatCount++;
  const sentences = text
    .split(/[.!?]+\s|\n+/)
    .map((s) => wordsOf(s).length)
    .filter((n) => n > 0);
  return {
    words: words.length,
    fillerCount,
    topFillers: Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([word, count]) => ({ word, count })),
    repeatCount,
    avgSentenceWords: sentences.length
      ? Math.round(
          (sentences.reduce((a, b) => a + b, 0) / sentences.length) * 10,
        ) / 10
      : 0,
  };
}

export function deliveryMetrics(
  text: string,
  audio: AudioStats,
): DeliveryMetrics {
  const t = textMetrics(text);
  const duration = Math.max(audio.durationSec, 1);
  const per100 = (n: number) =>
    t.words ? Math.round((n / t.words) * 1000) / 10 : 0;
  return {
    words: t.words,
    durationSec: Math.round(duration * 10) / 10,
    wpm: Math.round((t.words / duration) * 60),
    speakingRatio: Math.min(
      1,
      Math.round((audio.speakingSec / duration) * 100) / 100,
    ),
    fillerCount: t.fillerCount,
    fillerPer100: per100(t.fillerCount),
    topFillers: t.topFillers,
    repeatCount: t.repeatCount,
    repeatsPer100: per100(t.repeatCount),
    pauseCount: audio.pauseCount,
    longPauseCount: audio.longPauseCount,
    longestPauseSec: audio.longestPauseSec,
    avgSentenceWords: t.avgSentenceWords,
  };
}

export type FluencyResult = {
  score: number | null; // 0-5, null when there is not enough speech to judge
  notes: string[];
};

// Deterministic, level-tuned fluency score. Same inputs and level always give the same result.
export function scoreFluency(m: DeliveryMetrics, level: Level): FluencyResult {
  if (m.words < 20 || m.durationSec < 10)
    return {
      score: null,
      notes: [
        "Too little speech to judge fluency. Aim for 30 seconds or more per answer.",
      ],
    };
  const c = LEVEL_CONFIG[level].fluency;
  let score = 5;
  const notes: string[] = [];
  if (m.wpm < c.paceLow) {
    score -= Math.min(1.5, ((c.paceLow - m.wpm) / c.paceLow) * 4);
    notes.push(
      `Pace was ${m.wpm} words per minute, slower than the ${c.paceLow}-${c.paceHigh} target for this level.`,
    );
  } else if (m.wpm > c.paceHigh) {
    score -= Math.min(1.5, ((m.wpm - c.paceHigh) / c.paceHigh) * 4);
    notes.push(
      `Pace was ${m.wpm} words per minute, faster than the ${c.paceLow}-${c.paceHigh} target for this level.`,
    );
  } else notes.push(`Pace of ${m.wpm} words per minute is within the target.`);
  if (m.fillerPer100 > c.fillerPer100) {
    score -= Math.min(
      2,
      ((m.fillerPer100 - c.fillerPer100) / Math.max(c.fillerPer100, 1)) * 0.8,
    );
    const list = m.topFillers.map((f) => `"${f.word}" x${f.count}`).join(", ");
    notes.push(
      `${m.fillerCount} filler words (${m.fillerPer100} per 100 words, limit ${c.fillerPer100}): ${list}.`,
    );
  } else
    notes.push(
      `Filler words were low (${m.fillerPer100} per 100 words, limit ${c.fillerPer100}).`,
    );
  const minutes = Math.max(m.durationSec / 60, 0.25);
  const pausesPerMin = m.longPauseCount / minutes;
  if (pausesPerMin > c.longPausesPerMin) {
    score -= Math.min(
      1.5,
      ((pausesPerMin - c.longPausesPerMin) / Math.max(c.longPausesPerMin, 1)) *
        0.7,
    );
    notes.push(
      `${m.longPauseCount} long pauses (1.5 s or more), longest ${m.longestPauseSec} s.`,
    );
  } else if (m.longPauseCount)
    notes.push(
      `${m.longPauseCount} long ${m.longPauseCount === 1 ? "pause" : "pauses"}, within the limit for this level.`,
    );
  if (m.repeatsPer100 > c.repeatsPer100) {
    score -= Math.min(1, (m.repeatsPer100 - c.repeatsPer100) * 0.3);
    notes.push(
      `${m.repeatCount} repeated words or restarts ("the the", "I I").`,
    );
  }
  return { score: Math.max(0, Math.min(5, Math.round(score))), notes };
}
