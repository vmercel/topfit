import { z } from "zod";
import { LEVELS, type Dimension, type Level } from "./levels";

export const LevelSchema = z.enum(LEVELS);
// Measured in the browser from the recording. Text-based numbers are recomputed on the server.
export const AudioSchema = z.object({
  durationSec: z.number().min(0).max(300),
  speakingSec: z.number().min(0).max(300),
  pauseCount: z.number().int().min(0).max(500),
  longPauseCount: z.number().int().min(0).max(500),
  longestPauseSec: z.number().min(0).max(300),
});

export const QuestionSchema = z.object({
  question: z.string().min(8).max(600),
  focus: z.string().min(2).max(200),
});
export const PlanSchema = z.object({
  questions: z.array(QuestionSchema).min(3).max(5),
});
export const FollowupSchema = z.object({
  needed: z.boolean(),
  question: z.string().max(600),
  reason: z.string().max(200),
});
export const TurnSchema = z.object({
  question: z.string(),
  focus: z.string(),
  answer: z.string().max(5000),
  mainIndex: z.number().int().min(0).max(4),
  followup: z.boolean(),
  audio: AudioSchema.optional(),
});
export const SessionSchema = z.object({
  version: z.literal(1),
  userId: z.string(),
  id: z.string(),
  expires: z.number(),
  endsAt: z.number().optional(),
  questionsComplete: z.boolean().optional(),
  resume: z.string().max(26000),
  role: z.string().max(500),
  job: z.string().max(14000),
  stage: z.string().max(80),
  level: LevelSchema.default("normal"),
  plan: z.array(QuestionSchema).min(3).max(5),
  mainIndex: z.number().int().min(0).max(4),
  current: QuestionSchema,
  isFollowup: z.boolean(),
  turns: z.array(TurnSchema).max(10),
});
const Score = z.number().int().min(0).max(5);
export const KeyElementSchema = z.object({
  label: z.string().max(80),
  covered: z.boolean(),
  note: z.string().max(300),
});
// One piece of the model answer. element is the name of the key element it carries,
// or an empty string for connecting words.
export const SampleSegmentSchema = z.object({
  text: z.string().min(1).max(500),
  element: z.string().max(80),
});
// What the grader model returns. Fluency is NOT here: it is measured, not guessed.
export const EvaluationSchema = z.object({
  turnIndex: z.number().int().min(0).max(9),
  relevance: Score,
  accuracy: Score,
  depth: Score,
  evidence: Score,
  organization: Score,
  articulation: Score,
  strength: z.string().max(600),
  improve: z.string().max(800),
  communicationNote: z.string().max(700),
  evidenceQuote: z.string().max(500),
  keyElements: z.array(KeyElementSchema).min(2).max(6),
  sampleAnswer: z.array(SampleSegmentSchema).min(2).max(14),
});
export const FeedbackSchema = z.object({
  summary: z.string().max(1200),
  strengths: z.array(z.string().max(400)).min(1).max(4),
  nextSteps: z.array(z.string().max(400)).min(2).max(5),
  evaluations: z.array(EvaluationSchema).min(1).max(10),
});
export type InterviewSession = z.infer<typeof SessionSchema>;
export type InterviewQuestion = z.infer<typeof QuestionSchema>;
export type InterviewTurn = z.infer<typeof TurnSchema>;
export type Feedback = z.infer<typeof FeedbackSchema>;
export type ModelEvaluation = z.infer<typeof EvaluationSchema>;
export type KeyElement = z.infer<typeof KeyElementSchema>;
export type SampleSegment = z.infer<typeof SampleSegmentSchema>;
export type Audio = z.infer<typeof AudioSchema>;
export type TurnEvaluation = ModelEvaluation & {
  fluency: number | null; // null: typed answer or too little speech
  fluencyNotes: string[];
  delivery: import("./delivery").DeliveryMetrics | null;
  score: number; // 0-100 for this answer, using the level weights
};
export type InterviewReport = Omit<Feedback, "evaluations"> & {
  evaluations: TurnEvaluation[];
  score: number;
  level: Level;
  bar: number;
  meetsBar: boolean;
  dimensions: { name: Dimension; score: number | null }[];
  groups: { id: string; label: string; score: number | null }[];
  turns: InterviewTurn[];
  completed: boolean;
  answeredMain: number;
  plannedMain: number;
};
export type InterviewView = {
  level: Level;
  endsAt?: number;
  questionsComplete?: boolean;
  token: string;
  question: InterviewQuestion;
  mainNumber: number;
  mainTotal: number;
  isFollowup: boolean;
  turns: InterviewTurn[];
};
