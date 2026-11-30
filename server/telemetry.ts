export interface OperationMetrics {
  requestId: string
  stage?: string
  status?: number
  durationMs?: number
  inputTokens?: number
  outputTokens?: number
  reason?: string
  providerStatus?: number
  removedQuotas?: number
}

export function recordOperation(event: string, metrics: OperationMetrics): void {
  console.info(JSON.stringify({ event, ...metrics }))
}
