export function currentPlanForLiveTurns<T extends { turnId: string }>(
  plansNewestFirst: readonly T[],
  liveTurnIds: Iterable<string | null | undefined>
): T | null {
  const live = new Set<string>();
  for (const id of liveTurnIds) {
    if (typeof id === "string" && id) live.add(id);
  }
  return plansNewestFirst.find((plan) => live.has(plan.turnId)) ?? null;
}
