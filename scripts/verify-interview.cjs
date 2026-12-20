// Integration tests execute the real TypeScript routes and engine, replacing only
// external identity, storage and model I/O with deterministic test fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
require.extensions[".ts"] = (module, filename) => {
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolve.call(
    this,
    request.startsWith("@/")
      ? path.join(root, "src", request.slice(2))
      : request,
    ...args,
  );
};
process.env.OPENAI_API_KEY = "synthetic-provider-key-for-tests-only";
process.env.INTERVIEW_SESSION_SECRET = "synthetic-signing-key-for-tests-only";
let user = { id: "user-a" };
let unavailable = false;
let captured = [];
let followReason = "Clarify the measurement context and tradeoffs. ".repeat(4);
let ownerFilter;
const resume =
  "Alex Example, software engineer. Built Python and SQL pipelines, monitored production failures, wrote tests and deployed services. Led a migration from batch processing to incremental ingestion. Improved reliability through validation and documented rollback procedures.";
const load = Module._load;
class MockOpenAI {
  constructor() {
    this.chat = {
      completions: {
        parse: async (request) => {
          if (unavailable)
            throw new Error(
              "Provider unavailable; a private secret must not appear in the response.",
            );
          captured.push(request);
          const name = request.response_format.json_schema.name;
          const input = JSON.parse(request.messages[1].content);
          let parsed;
          if (name === "interview_plan") {
            const count = Number(
              request.messages[0].content.match(/exactly (\d+)/)[1],
            );
            parsed = {
              questions: Array.from({ length: count }, (_, i) => ({
                question: `Describe the decision and result in your pipeline project, part ${i + 1}?`,
                focus: "Ownership and reasoning",
              })),
            };
          } else if (name === "interview_followup") {
            parsed = {
              needed: input.answer.includes("latency"),
              question: "How did you measure that latency change?",
              reason: followReason,
            };
          } else {
            parsed = {
              summary: "A useful practice round.",
              strengths: ["Clear ownership"],
              nextSteps: ["Explain a tradeoff", "Add observed outcomes"],
              evaluations: input.turns.map((turn, turnIndex) => ({
                turnIndex,
                relevance: 4,
                accuracy: 4,
                depth: 3,
                evidence: 4,
                organization: 3,
                articulation: 3,
                strength: "A specific action",
                improve: "State an outcome",
                communicationNote: "Lead with the point.",
                evidenceQuote: turn.answer.slice(0, 12),
                keyElements: [
                  { label: "Situation", covered: true, note: "Stated." },
                  { label: "Result", covered: false, note: "Missing." },
                ],
                sampleAnswer: [
                  { text: "In my pipeline project, ", element: "Situation" },
                  { text: "I changed the approach and ", element: "" },
                  { text: "[the result you observed].", element: "Result" },
                ],
              })),
            };
          }
          return { choices: [{ message: { parsed } }] };
        },
      },
    };
    this.audio = {
      speech: {
        create: async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            headers: { "Content-Type": "audio/mpeg" },
          }),
      },
      transcriptions: {
        create: async () => ({
          text: "I measured the change with a controlled benchmark.",
        }),
      },
    };
  }
}
Module._load = function (request, parent, ...rest) {
  if (request === "openai") return MockOpenAI;
  if (request === "@/lib/supabase-server")
    return { currentUser: async () => user };
  if (request === "@/lib/supabase")
    return {
      supabaseAdmin: () => ({
        from: () => ({
          select() {
            return this;
          },
          eq(key, value) {
            if (key === "user_id") ownerFilter = value;
            if (key === "id") this.id = value;
            return this;
          },
          async single() {
            return {
              data:
                this.id === "owned-resume" && ownerFilter === user?.id
                  ? { raw_text: resume }
                  : null,
            };
          },
        }),
      }),
    };
  return load.call(this, request, parent, ...rest);
};
const { NextRequest } = require("next/server");
const {
  signSession,
  readSession,
  newSession,
} = require("../src/lib/interview/session.ts");
const {
  recordAnswer,
  buildReport,
  weightedScore,
} = require("../src/lib/interview/engine.ts");
const {
  deliveryMetrics,
  scoreFluency,
  statsFromFrames,
  textMetrics,
} = require("../src/lib/interview/delivery.ts");
const {
  Endpointer,
  looksIncomplete,
  mergeAudio,
} = require("../src/lib/interview/live.ts");
const { LEVELS, LEVEL_CONFIG } = require("../src/lib/interview/levels.ts");
const {
  FeedbackSchema,
  SessionSchema,
} = require("../src/lib/interview/contracts.ts");
const routes = Object.fromEntries(
  ["start", "turn", "speech", "transcribe", "regrade"].map((name) => [
    name,
    require(`../src/app/api/interview/${name}/route.ts`),
  ]),
);
const origin = "https://topfit.test";
let checks = 0;
const check = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks++;
};
async function post(name, body, extra = {}) {
  const form = body instanceof FormData;
  const req = new NextRequest(`${origin}/api/interview/${name}`, {
    method: "POST",
    headers: {
      origin,
      ...(form ? {} : { "Content-Type": "application/json" }),
      ...extra,
    },
    body: form ? body : JSON.stringify(body),
  });
  const res = await routes[name].POST(req);
  return {
    status: res.status,
    body: res.headers.get("content-type")?.includes("application/json")
      ? await res.json()
      : await res.arrayBuffer(),
  };
}
function startForm() {
  const form = new FormData();
  form.set("role", "Software Engineer");
  form.set("resumeText", resume);
  form.set("stage", "technical");
  form.set("count", "3");
  return form;
}
(async () => {
  user = null;
  check(
    (await post("start", startForm())).status,
    401,
    "Signed-out callers are blocked",
  );
  user = { id: "user-a" };
  check(
    (await post("start", startForm(), { origin: "https://other.test" })).status,
    403,
    "Cross-origin requests are blocked",
  );
  const invalid = startForm();
  invalid.set("count", "9");
  check((await post("start", invalid)).status, 400);
  const short = startForm();
  short.set("resumeText", "short");
  check((await post("start", short)).status, 400);
  const saved = startForm();
  saved.delete("resumeText");
  saved.set("resumeId", "owned-resume");
  const savedResult = await post("start", saved);
  check(savedResult.status, 200);
  check(ownerFilter, "user-a", "Saved resume lookup enforces ownership");
  saved.set("resumeId", "someone-elses-resume");
  check((await post("start", saved)).status, 400);
  const start = await post("start", startForm());
  check(start.status, 200);
  check(start.body.mainTotal, 3);
  const token = start.body.token;
  const session = readSession(token, user.id);
  check(session.plan.length, 3);
  assert.throws(() => readSession(token, "user-b"), /another account/);
  checks++;
  const [body, signature] = token.split(".");
  const tampered = JSON.parse(Buffer.from(body, "base64url"));
  tampered.resume = "modified";
  assert.throws(
    () =>
      readSession(
        Buffer.from(JSON.stringify(tampered)).toString("base64url") +
          "." +
          signature,
        user.id,
      ),
    /Invalid/,
  );
  checks++;
  assert.throws(
    () =>
      readSession(
        signSession({ ...session, expires: Date.now() - 100 }),
        user.id,
      ),
    /expired/,
  );
  checks++;
  check(
    (await post("turn", { token, action: "answer", answer: "" })).status,
    400,
  );
  check(
    (await post("turn", { token, action: "answer", answer: "a".repeat(5001) }))
      .status,
    400,
  );
  const empty = await post("turn", { token, action: "finish" });
  check(empty.status, 200);
  check(empty.body.report.turns.length, 0);
  check(empty.body.report.score, 0);
  check(Number.isFinite(empty.body.report.score), true);
  check(
    start.body.endsAt > Date.now(),
    true,
    "A server-signed timer is returned",
  );
  const badDuration = startForm();
  badDuration.set("durationMinutes", "999");
  check((await post("start", badDuration)).status, 400);
  const timed = await post("turn", {
    token: signSession({ ...session, endsAt: Date.now() - 1 }),
    action: "finish",
  });
  check(
    timed.body.report.turns.length,
    0,
    "An unanswered timed interview can end safely",
  );
  const follow = await post("turn", {
    token,
    action: "answer",
    answer: "I improved latency by changing the query plan.",
  });
  check(follow.status, 200);
  check(follow.body.isFollowup, true);
  check(follow.body.mainNumber, 1);
  check(
    readSession(follow.body.token, user.id).current.focus.length > 120,
    true,
    "Long follow-up context remains valid in a signed session",
  );
  check(
    (await post("speech", { token: follow.body.token })).status,
    200,
    "Follow-up speech uses the same valid question contract",
  );
  check(
    captured.at(-1).messages[1].content.includes("I improved latency"),
    true,
    "Follow-ups receive the actual user answer",
  );
  followReason = "x";
  const shortFollow = await post("turn", {
    token,
    action: "answer",
    answer: "I improved latency.",
  });
  check(
    readSession(shortFollow.body.token, user.id).current.focus,
    session.current.focus,
    "A too-short follow-up reason uses the valid main focus",
  );
  const second = await post("turn", {
    token: follow.body.token,
    action: "answer",
    answer: "I measured latency with a benchmark.",
  });
  check(second.body.mainNumber, 2, "At most one follow-up per main question");
  check(second.body.isFollowup, false);
  const third = await post("turn", {
    token: second.body.token,
    action: "skip",
  });
  check(third.body.mainNumber, 3);
  const wrapped = await post("turn", {
    token: third.body.token,
    action: "answer",
    answer: "I documented validation failures and rehearsed rollback.",
  });
  check(wrapped.status, 200);
  check(wrapped.body.questionsComplete, true);
  check(
    wrapped.body.report,
    undefined,
    "No grades are exposed while the room is open",
  );
  check(
    (
      await post("turn", {
        token: wrapped.body.token,
        action: "answer",
        answer: "Duplicate",
      })
    ).status,
    400,
  );
  const final = await post("turn", {
    token: wrapped.body.token,
    action: "finish",
  });
  check(final.status, 200);
  check(final.body.report.completed, true);
  check(final.body.report.turns.length, 4);
  check(final.body.report.answeredMain, 2);
  check(final.body.report.plannedMain, 3);
  check(
    final.body.report.evaluations[2].relevance,
    0,
    "Skipped answers must score zero",
  );
  check(
    final.body.report.score,
    53, // three answers at 70/100 (Normal weights, fluency not measured) and one skipped answer at 0
    "Overall score is computed from rubric, not invented by the model",
  );
  const partial = await post("turn", {
    token,
    action: "finish",
    answer: "I wrote reproducible tests for the migration.",
  });
  check(partial.body.report.completed, false);
  check(partial.body.report.turns.length, 1);
  const assessment = FeedbackSchema.parse({
    summary: "Summary",
    strengths: ["Strength"],
    nextSteps: ["One", "Two"],
    evaluations: [
      {
        turnIndex: 0,
        relevance: 5,
        accuracy: 5,
        depth: 5,
        evidence: 5,
        organization: 5,
        articulation: 5,
        strength: "Strength",
        improve: "Improve",
        communicationNote: "Note",
        evidenceQuote: "invented quote",
        keyElements: [
          { label: "A", covered: true, note: "n" },
          { label: "B", covered: false, note: "n" },
        ],
        sampleAnswer: [
          { text: "One ", element: "A" },
          { text: "two.", element: "" },
        ],
      },
    ],
  });
  const one = recordAnswer(session, "My actual answer.");
  check(
    buildReport(one, assessment, false).evaluations[0].evidenceQuote,
    "",
    "Unverifiable quotes are removed",
  );
  assert.throws(
    () => buildReport(one, { ...assessment, evaluations: [] }, false),
    /incomplete/,
  );
  checks++;
  assert.throws(
    () =>
      recordAnswer(
        { ...session, turns: Array(10).fill(one.turns[0]) },
        "extra",
      ),
    /limit/,
  );
  checks++;
  check(SessionSchema.safeParse({ ...session, mainIndex: 9 }).success, false);
  check((await post("speech", { token })).status, 200);
  check((await post("speech", { token: "invalid" })).status, 400);
  const recording = new FormData();
  recording.set("token", token);
  recording.set(
    "audio",
    new File([new Uint8Array(200)], "answer.webm", { type: "audio/webm" }),
  );
  const transcription = await post("transcribe", recording);
  check(transcription.status, 200);
  check(transcription.body.text.includes("controlled benchmark"), true);
  const wrongAudio = new FormData();
  wrongAudio.set("token", token);
  wrongAudio.set(
    "audio",
    new File([new Uint8Array(200)], "image.png", { type: "image/png" }),
  );
  check((await post("transcribe", wrongAudio)).status, 400);
  // ---- Grading levels, measured delivery and regrade ----
  const lvlForm = startForm();
  lvlForm.set("level", "advanced");
  const adv = await post("start", lvlForm);
  check(adv.status, 200);
  check(adv.body.level, "advanced", "Chosen level is stored in the session");
  check(readSession(adv.body.token, user.id).level, "advanced");
  check(
    captured.at(-1).messages[0].content.includes("demanding questions"),
    true,
    "Advanced level changes how questions are planned",
  );
  const badLevel = startForm();
  badLevel.set("level", "expert");
  check((await post("start", badLevel)).status, 400);
  check(start.body.level, "normal", "Level defaults to normal");
  // Audio details are validated and stored; text metrics are not accepted from the client.
  const spoken =
    "So um the problem was that the nightly job was slow, and uh I I profiled it and found a bad join. I rewrote the join, added an index, and the run dropped from two hours to forty minutes, which let the team ship on time. Basically we kept a rollback plan ready.";
  const audio = {
    durationSec: 24,
    speakingSec: 19,
    pauseCount: 3,
    longPauseCount: 2,
    longestPauseSec: 2.1,
  };
  check(
    (
      await post("turn", {
        token: adv.body.token,
        action: "answer",
        answer: spoken,
        audio: { durationSec: -5 },
      })
    ).status,
    400,
    "Malformed audio details are rejected",
  );
  const spokenTurn = await post("turn", {
    token: adv.body.token,
    action: "answer",
    answer: spoken,
    audio,
  });
  check(spokenTurn.status, 200);
  check(
    readSession(spokenTurn.body.token, user.id).turns[0].audio.durationSec,
    24,
  );
  const spokenFinish = await post("turn", {
    token: spokenTurn.body.token,
    action: "finish",
  });
  const rep0 = spokenFinish.body.report;
  check(rep0.level, "advanced");
  check(rep0.bar, 80);
  check(
    typeof rep0.evaluations[0].fluency,
    "number",
    "Spoken answers get a fluency score",
  );
  check(
    rep0.evaluations[0].delivery.fillerCount >= 3,
    true,
    "Fillers counted on the server",
  );
  check(rep0.evaluations[0].keyElements.length, 2);
  check(
    rep0.evaluations[0].sampleAnswer.map((x) => x.text).join("").length > 20,
    true,
  );
  check(typeof spokenFinish.body.regradeToken, "string");
  const regraded = await post("regrade", {
    token: spokenFinish.body.regradeToken,
    level: "normal",
  });
  check(regraded.status, 200);
  check(regraded.body.report.level, "normal");
  check(
    regraded.body.report.score > rep0.score,
    true,
    "Same answers score higher at Normal than at Advanced",
  );
  check(
    (
      await post("regrade", {
        token: spokenFinish.body.regradeToken,
        level: "x",
      })
    ).status,
    400,
  );
  check((await post("regrade", { token: "bad", level: "normal" })).status, 400);
  check(
    captured.at(-1).messages[0].content.includes("NORMAL level calibration"),
    true,
    "Regrade sends the requested level's calibration to the grader",
  );
  const mm = JSON.parse(captured.at(-1).messages[1].content).turns[0];
  check(mm.spoken, true);
  check(mm.measuredDelivery.words > 30, true);
  // Typed answers: fluency is not measured and does not drag the score down.
  const typedSession = recordAnswer(
    session,
    "I measured the change with a benchmark and documented the result.",
  );
  const typedRep = buildReport(typedSession, assessment, false, "medium");
  check(typedRep.evaluations[0].fluency, null);
  check(typedRep.dimensions.find((d) => d.name === "fluency").score, null);
  // Fluency scoring is deterministic and tunable by level.
  const m = deliveryMetrics(spoken, audio);
  const f = {};
  for (const l of LEVELS) f[l] = scoreFluency(m, l).score;
  check(
    f.normal >= f.medium && f.medium >= f.advanced,
    true,
    "Stricter levels never score fluency higher",
  );
  check(
    f.normal > f.advanced,
    true,
    "Levels change the fluency verdict for the same recording",
  );
  check(
    scoreFluency(m, "medium").score,
    f.medium,
    "Fluency scoring is repeatable",
  );
  const clean = deliveryMetrics(
    "I led the migration. We moved the nightly batch to incremental loads, which cut the run time and let the team ship each morning. I wrote the validation checks and the rollback steps.",
    {
      durationSec: 11,
      speakingSec: 10,
      pauseCount: 0,
      longPauseCount: 0,
      longestPauseSec: 0,
    },
  );
  check(
    scoreFluency(clean, "advanced").score >= 4,
    true,
    "A clean answer scores well even at Advanced",
  );
  check(
    scoreFluency(
      deliveryMetrics("Short.", {
        durationSec: 3,
        speakingSec: 2,
        pauseCount: 0,
        longPauseCount: 0,
        longestPauseSec: 0,
      }),
      "normal",
    ).score,
    null,
    "Too little speech is not scored",
  );
  check(textMetrics("um um so uh like the the plan").fillerCount >= 3, true);
  check(textMetrics("the the plan").repeatCount, 1);
  check(
    textMetrics("and uh I I profiled it").repeatCount,
    1,
    "Repeated I counts as a restart",
  );
  // Pause statistics from frame energies: 1 s speech, 2 s silence, 1 s speech.
  const frames = [
    ...Array(20).fill(0.1),
    ...Array(40).fill(0.001),
    ...Array(20).fill(0.1),
  ];
  const ps = statsFromFrames(frames, 0.05);
  check(ps.longPauseCount, 1);
  check(ps.longestPauseSec, 2);
  check(Math.round(ps.speakingSec), 2);
  // Level weights favour different dimensions; scores stay within 0-100.
  const flat = {
    relevance: 5,
    accuracy: 3,
    depth: 3,
    evidence: 3,
    organization: 5,
    articulation: 5,
    fluency: null,
  };
  check(weightedScore(flat, "normal") > weightedScore(flat, "advanced"), true);
  check(
    LEVELS.every((l) => LEVEL_CONFIG[l].bar > 0 && LEVEL_CONFIG[l].bar <= 100),
    true,
  );
  // ---- Hands-free end-of-speech detection ----
  const run = (plan) => {
    const ep = new Endpointer();
    let t = 0;
    for (const [ms, rms] of plan) {
      for (let i = 0; i < ms / 50; i++) {
        t += 50;
        if (ep.update(rms, t) === "ended") return { ended: true, at: t };
      }
    }
    return { ended: false, at: t, heard: ep.heardSpeech };
  };
  // 0.6 s room noise, 4 s speech with a 0.8 s thinking pause, then silence.
  const talk = run([
    [600, 0.003],
    [2000, 0.08],
    [800, 0.003],
    [2000, 0.08],
    [3000, 0.003],
  ]);
  check(talk.ended, true, "Detects the end of an answer");
  check(
    talk.at > 5400 && talk.at < 7600,
    true,
    "Ends about 1.5 s after the last word, not during a short pause",
  );
  check(
    run([
      [600, 0.003],
      [800, 0.003],
      [800, 0.08],
      [1000, 0.003],
    ]).ended,
    false,
    "Short pause mid-answer does not end it",
  );
  check(
    run([
      [600, 0.02],
      [20000, 0.02],
    ]).heard,
    false,
    "Steady background noise is not speech",
  );
  check(
    run([
      [600, 0.003],
      [200, 0.08],
      [4000, 0.003],
    ]).ended,
    false,
    "A cough or click shorter than the minimum is ignored",
  );
  check(
    run([
      [600, 0.003],
      [30000, 0.003],
    ]).ended,
    false,
    "Silence alone never ends the turn",
  );
  check(looksIncomplete("I built the pipeline and"), true);
  check(looksIncomplete("We chose Kafka because,"), true);
  check(looksIncomplete("I reduced the run time by half."), false);
  check(looksIncomplete("So that was the result"), false);
  const merged = mergeAudio(
    {
      durationSec: 10,
      speakingSec: 8,
      pauseCount: 1,
      longPauseCount: 0,
      longestPauseSec: 0.9,
    },
    {
      durationSec: 6,
      speakingSec: 5,
      pauseCount: 0,
      longPauseCount: 0,
      longestPauseSec: 0,
    },
  );
  check(
    merged.longPauseCount,
    1,
    "A pause between two segments counts as a long pause",
  );
  check(merged.durationSec, 17.5);
  unavailable = true;
  const failure = await post("start", startForm());
  check(failure.status, 502);
  check(
    JSON.stringify(failure.body).includes("private secret"),
    false,
    "Provider error content is not exposed",
  );
  console.log(
    `PASS: ${checks} interview API, state, ownership, adaptive follow-up, grading and audio contract checks (external I/O mocked).`,
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
