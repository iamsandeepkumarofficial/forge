export function liveMessagePrefix<T extends { id: string }>(
  liveRows: T[],
  fromMessageId: string
): T[] | null {
  const idx = liveRows.findIndex((row) => row.id === fromMessageId);
  if (idx < 0) return null;
  return liveRows.slice(0, idx);
}

export function idsFromMessageOnward<T extends { id: string }>(
  liveRows: T[],
  fromMessageId: string
): string[] | null {
  const idx = liveRows.findIndex((row) => row.id === fromMessageId);
  if (idx < 0) return null;
  return liveRows.slice(idx).map((row) => row.id);
}

export function turnIdsFromMessageOnward<
  T extends { id: string; turnId?: string | null }
>(liveRows: T[], fromMessageId: string): string[] | null {
  const ids = idsFromMessageOnward(liveRows, fromMessageId);
  if (!ids) return null;
  const hidden = new Set(ids);
  const turns: string[] = [];
  const seen = new Set<string>();
  for (const row of liveRows) {
    if (!hidden.has(row.id)) continue;
    const turnId = row.turnId;
    if (!turnId || seen.has(turnId)) continue;
    seen.add(turnId);
    turns.push(turnId);
  }
  return turns;
}
