export type DiffLineType = "context" | "add" | "remove";

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface JsonDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  hasChanges: boolean;
}

/**
 * Computes a deterministic line-by-line unified diff between two JSON strings.
 * Uses prefix/suffix trimming + LCS table for exact minimal diffs on config files.
 */
export function computeLineDiff(beforeText: string, afterText: string): JsonDiffResult {
  const beforeLines = beforeText.replace(/\r\n/g, "\n").split("\n");
  const afterLines = afterText.replace(/\r\n/g, "\n").split("\n");

  let start = 0;
  while (start < beforeLines.length && start < afterLines.length && beforeLines[start] === afterLines[start]) {
    start++;
  }

  let endBefore = beforeLines.length - 1;
  let endAfter = afterLines.length - 1;
  while (endBefore >= start && endAfter >= start && beforeLines[endBefore] === afterLines[endAfter]) {
    endBefore--;
    endAfter--;
  }

  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (let i = 0; i < start; i++) {
    lines.push({ type: "context", content: beforeLines[i], oldLineNumber: i + 1, newLineNumber: i + 1 });
    unchanged++;
  }

  const midBefore = beforeLines.slice(start, endBefore + 1);
  const midAfter = afterLines.slice(start, endAfter + 1);
  const m = midBefore.length;
  const n = midAfter.length;

  // Fallback for very large changed blocks to stay bounded in memory
  if (m * n > 250_000) {
    for (let i = 0; i < m; i++) {
      lines.push({ type: "remove", content: midBefore[i], oldLineNumber: start + i + 1 });
      removed++;
    }
    for (let j = 0; j < n; j++) {
      lines.push({ type: "add", content: midAfter[j], newLineNumber: start + j + 1 });
      added++;
    }
  } else {
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midBefore[i] === midAfter[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midBefore[i] === midAfter[j]) {
        lines.push({
          type: "context",
          content: midBefore[i],
          oldLineNumber: start + i + 1,
          newLineNumber: start + j + 1,
        });
        unchanged++;
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        lines.push({ type: "remove", content: midBefore[i], oldLineNumber: start + i + 1 });
        removed++;
        i++;
      } else {
        lines.push({ type: "add", content: midAfter[j], newLineNumber: start + j + 1 });
        added++;
        j++;
      }
    }

    while (i < m) {
      lines.push({ type: "remove", content: midBefore[i], oldLineNumber: start + i + 1 });
      removed++;
      i++;
    }
    while (j < n) {
      lines.push({ type: "add", content: midAfter[j], newLineNumber: start + j + 1 });
      added++;
      j++;
    }
  }

  for (let offset = 1; offset < beforeLines.length - endBefore; offset++) {
    const bIdx = endBefore + offset;
    const aIdx = endAfter + offset;
    lines.push({
      type: "context",
      content: beforeLines[bIdx],
      oldLineNumber: bIdx + 1,
      newLineNumber: aIdx + 1,
    });
    unchanged++;
  }

  return {
    lines,
    added,
    removed,
    unchanged,
    hasChanges: added > 0 || removed > 0,
  };
}

/**
 * Compacts diff lines to show only changed regions plus `contextLines` surrounding lines.
 */
export function compactDiffLines(lines: DiffLine[], contextLines = 3): Array<DiffLine | { type: "ellipsis"; skipped: number }> {
  const keep = new Array<boolean>(lines.length).fill(false);

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== "context") {
      const from = Math.max(0, i - contextLines);
      const to = Math.min(lines.length - 1, i + contextLines);
      for (let k = from; k <= to; k++) {
        keep[k] = true;
      }
    }
  }

  if (!keep.some(Boolean)) {
    return lines.slice(0, 20);
  }

  const result: Array<DiffLine | { type: "ellipsis"; skipped: number }> = [];
  let skipped = 0;

  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      if (skipped > 0) {
        result.push({ type: "ellipsis", skipped });
        skipped = 0;
      }
      result.push(lines[i]);
    } else {
      skipped++;
    }
  }

  if (skipped > 0) {
    result.push({ type: "ellipsis", skipped });
  }

  return result;
}
