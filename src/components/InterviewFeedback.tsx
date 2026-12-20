"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Sparkles,
  Clock,
  Trophy,
  MessageSquare,
} from "lucide-react";
import { useInterviewFeedback } from "./InterviewFeedbackProvider";
import {
  DIMENSIONS,
  DIMENSION_HELP,
  DIMENSION_LABELS,
  GROUPS,
  LEVELS,
  LEVEL_CONFIG,
  type Level,
} from "@/lib/interview/levels";
import type {
  InterviewReport,
  SampleSegment,
  TurnEvaluation,
} from "@/lib/interview/contracts";
import "./interview-practice.css";

const labels = DIMENSION_LABELS as Record<string, string>;
const pct = (v: number | null) => (v === null ? "Not measured" : `${v}/100`);

// Colour index per key element, so legend chips and highlighted text match.
function elementIndex(e: TurnEvaluation, name: string) {
  return e.keyElements.findIndex((k) => k.label === name);
}
function SampleAnswer({ e }: { e: TurnEvaluation }) {
  const segments: SampleSegment[] = e.sampleAnswer;
  return (
    <div className="iv-sample">
      <p className="iv-sample-text">
        {segments.map((seg, i) => {
          const idx = seg.element ? elementIndex(e, seg.element) : -1;
          return idx >= 0 ? (
            <mark key={i} className={`iv-key iv-key-${idx % 6}`}>
              {seg.text}
              <sup>{idx + 1}</sup>
            </mark>
          ) : (
            <span key={i}>{seg.text}</span>
          );
        })}
      </p>
      <ol className="iv-key-legend">
        {e.keyElements.map((k, i) => (
          <li key={i} className={`iv-key-${i % 6}`}>
            <span className="iv-key-chip">
              {i + 1}. {k.label}
            </span>
            <b className={k.covered ? "is-hit" : "is-miss"}>
              {k.covered ? "You covered this" : "Missing from your answer"}
            </b>
            <small>{k.note}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
function textReport(report: InterviewReport, role: string) {
  const lv = LEVEL_CONFIG[report.level];
  const head = `TopFit interview practice, ${role}\nGrading level: ${lv.label} (pass mark ${report.bar})\nScore: ${report.score}/100, ${report.meetsBar ? "meets" : "below"} the bar\n${report.groups.map((g) => `${g.label}: ${pct(g.score)}`).join("\n")}\n\n${report.summary}\n\nNext steps:\n${report.nextSteps.map((x) => "- " + x).join("\n")}`;
  const body = report.evaluations
    .map((e, i) => {
      const sample = e.sampleAnswer.map((x) => x.text).join("");
      const d = e.delivery;
      return `Question ${i + 1}: ${report.turns[i].question}\nYour answer: ${report.turns[i].answer}\nSample answer: ${sample}\nKey elements:\n${e.keyElements.map((k) => `- ${k.label}: ${k.covered ? "covered" : "missing"}. ${k.note}`).join("\n")}\nScores (0-5): ${DIMENSIONS.map((k) => `${labels[k]} ${k === "fluency" ? (e.fluency ?? "n/a") : (e as unknown as Record<string, number>)[k]}`).join(", ")}\nWhat worked: ${e.strength}\nTo improve: ${e.improve}\nCommunication: ${e.communicationNote}\nFluency: ${e.fluencyNotes.join(" ")}${d ? `\nDelivery: ${d.wpm} wpm, ${d.fillerCount} fillers, ${d.longPauseCount} long pauses` : ""}`;
    })
    .join("\n\n");
  return `${head}\n\n${body}`;
}
export default function InterviewFeedback() {
  const { result, restart, setResult } = useInterviewFeedback();
  const [regrading, setRegrading] = useState<Level | "">("");
  const router = useRouter();
  const [error, setError] = useState("");
  const [copyLabel, setCopyLabel] = useState("Copy feedback");
  const report = result?.report;
  const role = result?.role || "Interview practice";
  function reset() {
    restart();
    router.replace("/app/interview");
  }
  async function copyFeedback() {
    if (!report) return;
    const text = textReport(report, role);
    try {
      await navigator.clipboard.writeText(text);
      setCopyLabel("Copied");
    } catch {
      setError(
        "Clipboard unavailable. You can select and copy the feedback on this page.",
      );
    }
  }

  async function regrade(level: Level) {
    if (!result?.regradeToken || level === report?.level) return;
    setRegrading(level);
    setError("");
    try {
      const res = await fetch("/api/interview/regrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: result.regradeToken, level }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.report)
        throw new Error(data.error || "Could not regrade. Please retry.");
      setResult({ ...result, report: data.report });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not regrade.");
    } finally {
      setRegrading("");
    }
  }

  if (!report || !result)
    return (
      <main className="interview-studio iv-empty-feedback">
        <Trophy size={38} />
        <h1>Your next breakthrough starts with a conversation.</h1>
        <p>
          Finish an interview to unlock your scoreboard and personal feedback.
          Reports stay in memory in this tab; reloading clears them.
        </p>
        <Link href="/app/interview" className="iv-primary-button">
          Start an interview <ArrowRight size={16} />
        </Link>
      </main>
    );
  return (
    <main className="interview-studio iv-debrief">
      <header className="iv-page-heading">
        <p className="iv-eyebrow">THE DEBRIEF</p>
        <h1>
          A stronger answer <em>starts here.</em>
        </h1>
        <p>
          Your performance, the evidence behind it, and a concrete plan for next
          time.
        </p>
      </header>
      <div className="iv-result-meta">
        <span>
          <Check size={14} />{" "}
          {result.reason === "time"
            ? "Time completed"
            : result.reason === "manual"
              ? "Ended by you"
              : "Questions completed"}
        </span>
        <span>
          <Clock size={14} />
          {Math.floor(result.elapsed / 60)}m {result.elapsed % 60}s
        </span>
        <span>
          <MessageSquare size={14} />
          {report.turns.filter((t) => t.answer !== "[Skipped]").length}{" "}
          {report.turns.filter((t) => t.answer !== "[Skipped]").length === 1
            ? "answer"
            : "answers"}
        </span>
      </div>
      <section className="iv-level-switch" aria-label="Grading level">
        <div>
          <p className="iv-label">GRADED AT</p>
          <strong>{LEVEL_CONFIG[report.level].label} level</strong>
          <small>{LEVEL_CONFIG[report.level].tagline}</small>
        </div>
        <div role="group" aria-label="Regrade at another level">
          {LEVELS.map((id) => (
            <button
              key={id}
              aria-pressed={report.level === id}
              disabled={!!regrading || !result.regradeToken}
              onClick={() => regrade(id)}
            >
              {regrading === id ? "Regrading..." : LEVEL_CONFIG[id].label}
            </button>
          ))}
        </div>
        <small>
          {result.regradeToken
            ? "Regrade the same answers at a different level. Questions stay the same; only the grading changes."
            : "Regrading is not available for this report."}
        </small>
      </section>
      <div className="iv-report-top">
        <div
          className="iv-score"
          style={{ "--score": `${report.score}%` } as React.CSSProperties}
        >
          <span>OVERALL SCORE</span>
          <div className="iv-score-orbit">
            <strong>
              {report.score}
              <small>/100</small>
            </strong>
          </div>
          <p
            className={
              report.meetsBar ? "iv-bar iv-bar-yes" : "iv-bar iv-bar-no"
            }
          >
            {report.turns.length === 0
              ? "No answers submitted"
              : report.meetsBar
                ? `Meets the ${LEVEL_CONFIG[report.level].label} bar (${report.bar})`
                : `Below the ${LEVEL_CONFIG[report.level].label} bar (${report.bar})`}
          </p>
          <small>
            {report.answeredMain} / {report.plannedMain} main questions answered
          </small>
        </div>
        <section className="iv-report-summary">
          <h2>{role}</h2>
          <p>{report.summary}</p>
          <div className="iv-groups">
            {GROUPS.map((g) => {
              const group = report.groups.find((x) => x.id === g.id);
              return (
                <div key={g.id} className="iv-group">
                  <h3>
                    {g.label}
                    <span>{pct(group?.score ?? null)}</span>
                  </h3>
                  {g.dims.map((d) => {
                    const dim = report.dimensions.find((x) => x.name === d);
                    return (
                      <div key={d} title={DIMENSION_HELP[d]}>
                        <label htmlFor={`score-${d}`}>
                          {labels[d]}
                          <span>{pct(dim?.score ?? null)}</span>
                        </label>
                        <progress
                          id={`score-${d}`}
                          value={dim?.score ?? 0}
                          max={100}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <p className="iv-rubric">
        Every answer is rated 0 to 5 on seven dimensions. Content and
        communication are graded by AI from your transcript against the{" "}
        {LEVEL_CONFIG[report.level].label} level standard. Fluency is not
        guessed: it is calculated from your recording (pace, filler words, long
        pauses, repeated words) against this level&apos;s limits, and is left
        out for typed or very short answers. Dimensions are weighted by level,
        so {LEVEL_CONFIG[report.level].label} emphasises{" "}
        {(
          Object.entries(LEVEL_CONFIG[report.level].weights) as [
            string,
            number,
          ][]
        )
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([k]) => labels[k].toLowerCase())
          .join(", ")}
        . Skipped answers score zero. Camera video and body language are not
        graded. This is AI coaching, not a hiring prediction.
      </p>
      <div className="iv-feedback-grid">
        <section>
          <h2>
            <Check size={18} /> Keep doing this
          </h2>
          <ul>
            {report.strengths.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </section>
        <section>
          <h2>
            <Sparkles size={18} /> Your next practice plan
          </h2>
          <ol>
            {report.nextSteps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </section>
      </div>
      <section className="iv-answer-feedback">
        <div className="iv-section-heading">
          <h2>Question-by-question feedback</h2>
          <span>
            {report.turns.length} submitted{" "}
            {report.turns.length === 1 ? "answer" : "answers"}
          </span>
        </div>
        {report.evaluations.map((evaluation, i) => {
          const turn = report.turns[i];
          const skipped = turn.answer === "[Skipped]";
          const d = evaluation.delivery;
          return (
            <details key={i} open={i === 0}>
              <summary>
                <span>{String(i + 1).padStart(2, "0")}</span>
                <div>
                  {turn.question}
                  <small>{turn.followup ? "Follow-up" : "Main question"}</small>
                </div>
                <strong>
                  {evaluation.score}
                  <small>/100</small>
                </strong>
                <ChevronDown size={16} />
              </summary>
              <div className="iv-evaluation-body">
                <p className="iv-label">QUESTION</p>
                <p className="iv-question-text">{turn.question}</p>
                <p className="iv-label">YOUR ANSWER</p>
                <p className="iv-original-answer">{turn.answer}</p>
                {evaluation.evidenceQuote && (
                  <blockquote>“{evaluation.evidenceQuote}”</blockquote>
                )}
                <div className="iv-turn-scores">
                  {DIMENSIONS.map((k) => {
                    const v =
                      k === "fluency"
                        ? evaluation.fluency
                        : (evaluation as unknown as Record<string, number>)[k];
                    return (
                      <span key={k} title={DIMENSION_HELP[k]}>
                        {labels[k]} <b>{v === null ? "n/a" : `${v}/5`}</b>
                      </span>
                    );
                  })}
                </div>
                {!skipped && (
                  <>
                    <h3>Sample answer, key elements highlighted</h3>
                    <SampleAnswer e={evaluation} />
                    <h3>What worked</h3>
                    <p>{evaluation.strength}</p>
                    <h3>What to improve</h3>
                    <p>{evaluation.improve}</p>
                    <h3>Communication: organization and articulation</h3>
                    <p>{evaluation.communicationNote}</p>
                    <h3>Fluency</h3>
                    {d && (
                      <div
                        className="iv-delivery"
                        aria-label="Measured delivery"
                      >
                        <span>
                          <b>{d.wpm}</b> words/min
                        </span>
                        <span>
                          <b>{d.fillerCount}</b> fillers
                        </span>
                        <span>
                          <b>{d.longPauseCount}</b> long pauses
                        </span>
                        <span>
                          <b>{d.repeatCount}</b> repeats
                        </span>
                        <span>
                          <b>{d.avgSentenceWords}</b> words/sentence
                        </span>
                        <span>
                          <b>{Math.round(d.durationSec)}s</b> spoken
                        </span>
                      </div>
                    )}
                    <ul>
                      {evaluation.fluencyNotes.map((n, j) => (
                        <li key={j}>{n}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </details>
          );
        })}
      </section>
      <div className="iv-report-actions">
        <button className="iv-primary-button" onClick={reset}>
          Practice again <ArrowRight size={16} />
        </button>
        <button className="iv-secondary-button" onClick={copyFeedback}>
          {copyLabel}
        </button>
        <button
          className="iv-secondary-button"
          onClick={() => {
            // Open every question so the printout is complete.
            document
              .querySelectorAll<HTMLDetailsElement>(
                ".iv-answer-feedback details",
              )
              .forEach((el) => (el.open = true));
            window.print();
          }}
        >
          Print or save as PDF
        </button>
      </div>
      {error && (
        <p role="alert" className="iv-error">
          {error}
        </p>
      )}
      <p className="iv-footnote">
        Copy your feedback before leaving or reloading. This report stays in
        memory in this tab and is not saved to your account.
      </p>
    </main>
  );
}
