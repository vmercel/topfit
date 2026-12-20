// Grading levels. One place defines how strict each level is, so the model prompt,
// the weights, the fluency thresholds and the pass bar can never drift apart.
export const LEVELS = ["normal", "medium", "advanced"] as const;
export type Level = (typeof LEVELS)[number];

export const DIMENSIONS = [
  "relevance",
  "accuracy",
  "depth",
  "evidence",
  "organization",
  "articulation",
  "fluency",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const GROUPS: { id: string; label: string; dims: Dimension[] }[] = [
  {
    id: "content",
    label: "Content and accuracy",
    dims: ["relevance", "accuracy", "depth", "evidence"],
  },
  {
    id: "communication",
    label: "Communication",
    dims: ["organization", "articulation"],
  },
  { id: "fluency", label: "Fluency", dims: ["fluency"] },
];

export const DIMENSION_LABELS: Record<Dimension, string> = {
  relevance: "Relevance",
  accuracy: "Accuracy",
  depth: "Depth and reasoning",
  evidence: "Evidence and ownership",
  organization: "Fact organization",
  articulation: "Articulation",
  fluency: "Fluency",
};

export const DIMENSION_HELP: Record<Dimension, string> = {
  relevance: "Does the answer address the question that was asked?",
  accuracy: "Are the technical and factual claims correct?",
  depth: "Is the reasoning thoughtful, with tradeoffs and the why?",
  evidence: "Are there specific actions, decisions and observed results?",
  organization:
    "Are the facts ordered logically (context, action, result), with a clear lead and close?",
  articulation:
    "Precise word choice, concise sentences, no vague or rambling phrasing.",
  fluency:
    "Measured from your recording: pace, filler words, pauses and restarts.",
};

export type LevelConfig = {
  id: Level;
  label: string;
  tagline: string;
  // Pass mark on the 0-100 overall score.
  bar: number;
  // Relative weight of each dimension in the overall score.
  weights: Record<Dimension, number>;
  // Calibration text given to the grader. Same rubric, different anchors.
  calibration: string;
  // How hard the interviewer questions and probes.
  questionStyle: string;
  followupStyle: string;
  fluency: {
    paceLow: number; // words per minute
    paceHigh: number;
    fillerPer100: number; // tolerated filler words per 100 words
    longPausesPerMin: number; // tolerated pauses of 1.5 s or more
    repeatsPer100: number; // tolerated immediate word repeats per 100 words
  };
};

export const LEVEL_CONFIG: Record<Level, LevelConfig> = {
  normal: {
    id: "normal",
    label: "Normal",
    tagline: "Friendly screen. Rewards a clear, relevant answer.",
    bar: 60,
    weights: {
      relevance: 1.5,
      accuracy: 1,
      depth: 1,
      evidence: 1,
      organization: 1.25,
      articulation: 1,
      fluency: 0.75,
    },
    calibration:
      "NORMAL level calibration. Be encouraging. A 3 is a relevant, understandable answer with at least one concrete example. A 4 is a clear answer with a sound reason for the main decision. A 5 needs correct detail and a result, and is not expected for a first attempt. Do not penalise missing tradeoffs or edge cases heavily. Small factual slips cost one point at most.",
    questionStyle:
      "Ask approachable questions that a prepared candidate can answer from one project. Avoid trick questions.",
    followupStyle:
      "Ask a follow-up only to clarify a vague claim, and keep it simple.",
    fluency: {
      paceLow: 105,
      paceHigh: 195,
      fillerPer100: 7,
      longPausesPerMin: 4,
      repeatsPer100: 3,
    },
  },
  medium: {
    id: "medium",
    label: "Medium",
    tagline: "Typical hiring-manager bar. Expects reasons and results.",
    bar: 70,
    weights: {
      relevance: 1,
      accuracy: 1.25,
      depth: 1.25,
      evidence: 1.25,
      organization: 1,
      articulation: 1,
      fluency: 1,
    },
    calibration:
      "MEDIUM level calibration. Grade like a typical hiring manager. A 3 is relevant but generic: it lacks a reason for the key decision or an observed result. A 4 needs a specific example, a reasoned decision and an outcome. A 5 needs all of that plus a tradeoff or alternative considered, stated accurately. Factual errors in core claims cost up to two points. Vague ownership ('we did') caps evidence at 3.",
    questionStyle:
      "Ask questions that require explaining decisions, tradeoffs and outcomes from the candidate's real experience.",
    followupStyle:
      "Probe decisions, tradeoffs and measurements behind the claim.",
    fluency: {
      paceLow: 115,
      paceHigh: 180,
      fillerPer100: 4.5,
      longPausesPerMin: 2.5,
      repeatsPer100: 2,
    },
  },
  advanced: {
    id: "advanced",
    label: "Advanced",
    tagline: "Senior and final-round bar. Precise, defended, concise.",
    bar: 80,
    weights: {
      relevance: 0.75,
      accuracy: 1.5,
      depth: 1.5,
      evidence: 1.25,
      organization: 1.25,
      articulation: 1.25,
      fluency: 1.25,
    },
    calibration:
      "ADVANCED level calibration. Grade like a skeptical senior or final-round interviewer. A 3 is competent but would not stand out. A 4 needs precise, correct detail, an explicit tradeoff, and a defended decision with the observed result. A 5 is rare: it also anticipates failure modes or alternatives, shows judgment beyond the task, and is delivered concisely. Any incorrect core claim caps accuracy at 2. Unquantified or unsupported impact caps evidence at 3. Rambling or burying the point caps organization and articulation at 3.",
    questionStyle:
      "Ask demanding questions that test depth: design tradeoffs, failure modes, scale, and how the candidate would defend a decision under challenge.",
    followupStyle:
      "Challenge the answer: ask about the weakest assumption, an alternative they rejected, or what failed.",
    fluency: {
      paceLow: 125,
      paceHigh: 170,
      fillerPer100: 2.5,
      longPausesPerMin: 1.5,
      repeatsPer100: 1,
    },
  },
};

export function parseLevel(value: unknown): Level {
  return (LEVELS as readonly string[]).includes(String(value))
    ? (String(value) as Level)
    : "normal";
}
