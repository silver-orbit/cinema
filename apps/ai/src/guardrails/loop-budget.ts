/** What one question may use. `maxOutputTokens` counts per step, the rest per question. */
export const LOOP_BUDGET = {
  maxSteps: 5,
  maxOutputTokens: 600,
  maxRetries: 1,
  timeout: { firstChunkMs: 10_000, totalMs: 30_000 },
} as const;

/** The last step may not call tools, so every run ends with an answer. */
export function forceFinalAnswer({ stepNumber }: { stepNumber: number }) {
  return stepNumber >= LOOP_BUDGET.maxSteps - 1 ? { toolChoice: 'none' as const } : {};
}
