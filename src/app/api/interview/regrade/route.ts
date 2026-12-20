import { NextRequest, NextResponse } from "next/server";
import {
  interviewUser,
  interviewError,
  sessionBody,
} from "@/lib/interview/http";
import { evaluateInterview } from "@/lib/interview/ai";
import { LEVELS, parseLevel } from "@/lib/interview/levels";
export const maxDuration = 120;
// Grade the same submitted answers again at a different level. No new answers are accepted here.
export async function POST(req: NextRequest) {
  const auth = await interviewUser(req);
  if (auth.error) return auth.error;
  try {
    const { body, session } = await sessionBody(req, auth.user.id);
    if (!(LEVELS as readonly string[]).includes(String(body.level)))
      throw new Error("Invalid level. Choose normal, medium or advanced.");
    if (!session.turns.length)
      throw new Error("Invalid interview: there are no answers to grade.");
    const report = await evaluateInterview(
      session,
      !!session.questionsComplete,
      req.signal,
      parseLevel(body.level),
    );
    return NextResponse.json(
      { report },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return interviewError(error);
  }
}
