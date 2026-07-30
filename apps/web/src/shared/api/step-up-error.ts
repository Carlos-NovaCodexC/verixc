import { ApiError } from "./http-client";

export type StepUpErrorKind = "invalid" | "rate-limited" | "generic";

export function classifyStepUpError(error: unknown): StepUpErrorKind {
  if (error instanceof ApiError) {
    if (error.status === 401) return "invalid";
    if (error.status === 429) return "rate-limited";
  }
  return "generic";
}
