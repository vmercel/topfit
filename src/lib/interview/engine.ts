import type {
  Audio,
  Feedback,
  InterviewReport,
  InterviewSession,
  InterviewTurn,
  TurnEvaluation,
} from "./contracts";
import { deliveryMetrics, scoreFluency } from "./delivery";
import {
  DIMENSIONS,
  GROUPS,
  LEVEL_CONFIG,
  type Dimension,
  type Level,
} from "./levels";

export function recordAnswer(
  session: InterviewSession,
  answer: string,
  audio?: Audio,
): InterviewSession {
  if (session.turns.length >= 10)
    throw new Error("Interview turn limit reached.");
  const turn: InterviewTurn = {
    ...session.current,
    answer: answer.trim(),
    mainIndex: session.mainIndex,
    followup: session.isFollowup,
    ...(audio && answer.trim() !== "[Skipped]" ? { audio } : {}),
  };
  return { ...session, turns: [...session.turns, turn] };
}
export function nextMain(session: InterviewSession): InterviewSession | null {
  const next = session.mainIndex + 1;
  return next >= session.plan.length
    ? null
    : {
        ...session,
        mainIndex: next,
        current: session.plan[next],
        isFollowup: false,
      };
}
// Weighted mean of the dimensions that were actually measured, scaled to 0-100.
// A dimension with no evidence (fluency on a typed answer) is left out, not scored zero.
export function weightedScore(
  scores: Partial<Record<Dimension, number | null>>,
  level: Level,
) {
  const w = LEVEL_CONFIG[level].weights;
  let total = 0;
  let weight = 0;
  for (const d of DIMENSIONS) {
    const v = scores[d];
    if (typeof v !== "number") continue;
    total += (v / 5) * w[d];
    weight += w[d];
  }
  return weight ? Math.round((total / weight) * 100) : 0;
}

export function buildReport(
  session: InterviewSession,
  feedback: Feedback,
  completed: boolean,
  levelOverride?: Level,
): InterviewReport {
  const level = levelOverride ?? session.level;
  // Require exactly one evaluation for each turn, in order. Never accept a model-invented overall score.
  if (
    feedback.evaluations.length !== session.turns.length ||
    feedback.evaluations.some((e, i) => e.turnIndex !== i)
  )
    throw new Error(
      "The feedback was incomplete. Please retry the evaluation.",
    );
  const evaluations: TurnEvaluation[] = feedback.evaluations.map((e, i) => {
    const turn = session.turns[i];
    const skipped = turn.answer === "[Skipped]";
    const delivery =
      turn.audio && !skipped ? deliveryMetrics(turn.answer, turn.audio) : null;
    const fluency = delivery ? scoreFluency(delivery, level) : null;
    // Only quote and highlight text that is really in the model answer segments.
    const base = {
      ...e,
      evidenceQuote: turn.answer.includes(e.evidenceQuote)
        ? e.evidenceQuote
        : "",
    };
    const zeroed = skipped
      ? {
          relevance: 0,
          accuracy: 0,
          depth: 0,
          evidence: 0,
          organization: 0,
          articulation: 0,
          strength: "This question was skipped.",
          improve: "Attempt an answer in your next practice round.",
          communicationNote: "",
        }
      : {};
    const merged = { ...base, ...zeroed };
    const fluencyScore = skipped ? 0 : (fluency?.score ?? null);
    const result: TurnEvaluation = {
      ...merged,
      fluency: fluencyScore,
      fluencyNotes: skipped
        ? []
        : delivery
          ? (fluency?.notes ?? [])
          : [
              "Typed answer, so fluency was not measured. Record your answer to get pace, filler and pause feedback.",
            ],
      delivery,
      score: 0,
    };
    result.score = weightedScore({ ...result, fluency: result.fluency }, level);
    return result;
  });
  const mean = (d: Dimension) => {
    const vals = evaluations
      .map((e) => e[d])
      .filter((v): v is number => typeof v === "number");
    return vals.length
      ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 20)
      : null;
  };
  const dimensions = DIMENSIONS.map((name) => ({ name, score: mean(name) }));
  const groups = GROUPS.map((g) => {
    const vals = g.dims
      .map((d) => dimensions.find((x) => x.name === d)?.score)
      .filter((v): v is number => typeof v === "number");
    return {
      id: g.id,
      label: g.label,
      score: vals.length
        ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
        : null,
    };
  });
  // Overall: average of the per-answer weighted scores, so one measured dimension never skews others.
  const score = Math.round(
    evaluations.reduce((t, e) => t + e.score, 0) / evaluations.length,
  );
  const bar = LEVEL_CONFIG[level].bar;
  return {
    ...feedback,
    evaluations,
    score,
    level,
    bar,
    meetsBar: score >= bar,
    dimensions,
    groups,
    turns: session.turns,
    completed,
    answeredMain: new Set(
      session.turns
        .filter((t) => !t.followup && t.answer !== "[Skipped]")
        .map((t) => t.mainIndex),
    ).size,
    plannedMain: session.plan.length,
  };
}

// A stopped or timed-out empty round has no evidence to grade. Do not fabricate a score.
export function emptyReport(session: InterviewSession): InterviewReport {
  return {
    score: 0,
    level: session.level,
    bar: LEVEL_CONFIG[session.level].bar,
    meetsBar: false,
    dimensions: DIMENSIONS.map((name) => ({ name, score: 0 })),
    groups: GROUPS.map((g) => ({ id: g.id, label: g.label, score: 0 })),
    summary:
      "No answers were submitted, so there is no performance evidence to assess. Your next practice round is a fresh opportunity.",
    strengths: ["You set aside time to rehearse."],
    nextSteps: [
      "Answer the first question with a concrete example from your resume.",
      "Describe the situation, your action and an observed result.",
    ],
    evaluations: [],
    turns: [],
    completed: false,
    answeredMain: 0,
    plannedMain: session.plan.length,
  };
}
