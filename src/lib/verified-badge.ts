export type VerifiedBadgeRow = { user_id: string; verified: boolean };

// Fail closed: only an exact profile match and a literal database true qualify.
export function hasVerifiedBadge(rows: unknown, userId: string): boolean {
  if (!Array.isArray(rows)) return false;
  return rows.some((row: unknown) => {
    if (!row || typeof row !== "object") return false;
    return "user_id" in row && row.user_id === userId &&
      "verified" in row && row.verified === true;
  });
}