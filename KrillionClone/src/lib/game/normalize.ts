export function normalizeAnswer(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an)\s+/i, "")
    .trim();
}

/**
 * Optimal String Alignment (restricted Damerau-Levenshtein) distance:
 * counts insertions, deletions, substitutions, AND adjacent transpositions
 * (e.g. "portgual" -> "portugal") as a single edit (cost = 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (a === b) return 0;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
    }
  }

  return d[m][n];
}

export interface AnswerCandidateRow {
  canonical: string;
  normalized: string;
  aliasesJson: string;
  tier: string;
  score: number;
}

export function findBestAnswerMatch<T extends AnswerCandidateRow>(
  rawAnswer: string,
  candidates: T[]
): { row: T; wasFuzzy: boolean } | null {
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) return null;

  // 1. Exact normalized or alias match
  for (const row of candidates) {
    if (row.normalized === norm) {
      return { row, wasFuzzy: false };
    }
    const aliases: string[] = JSON.parse(row.aliasesJson || "[]");
    for (const alias of aliases) {
      if (normalizeAnswer(alias) === norm) {
        return { row, wasFuzzy: false };
      }
    }
  }

  // 2. Damerau-Levenshtein fuzzy match (never fuzzy-match < 5 chars)
  if (norm.length < 5) return null;
  const maxDist = norm.length >= 8 ? 2 : 1;

  let bestRow: T | null = null;
  let bestDist = Infinity;

  for (const row of candidates) {
    const targets = [row.normalized];
    const aliases: string[] = JSON.parse(row.aliasesJson || "[]");
    for (const alias of aliases) {
      const an = normalizeAnswer(alias);
      if (an.length >= 5) targets.push(an);
    }

    for (const target of targets) {
      if (Math.abs(target.length - norm.length) > maxDist) continue;
      const dist = damerauLevenshtein(norm, target);
      if (dist <= maxDist) {
        if (
          dist < bestDist ||
          (dist === bestDist && bestRow && row.score < bestRow.score)
        ) {
          bestDist = dist;
          bestRow = row;
        }
      }
    }
  }

  return bestRow ? { row: bestRow, wasFuzzy: true } : null;
}
