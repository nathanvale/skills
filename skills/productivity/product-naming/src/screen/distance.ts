function rowAt(
  matrix: readonly (readonly number[])[],
  index: number,
): readonly number[] {
  const row = matrix[index];
  if (row === undefined) {
    throw new Error(`Unexpected distance matrix row ${String(index)}.`);
  }
  return row;
}

function cellAt(row: readonly number[], index: number): number {
  const value = row[index];
  if (value === undefined) {
    throw new Error(`Unexpected distance matrix column ${String(index)}.`);
  }
  return value;
}

function buildInitialMatrix(rows: number, cols: number): number[][] {
  const matrix: number[][] = [];
  for (let row = 0; row <= rows; row += 1) {
    const line: number[] = [];
    for (let col = 0; col <= cols; col += 1) {
      if (row === 0) {
        line.push(col);
      } else if (col === 0) {
        line.push(row);
      } else {
        line.push(0);
      }
    }
    matrix.push(line);
  }
  return matrix;
}

export function damerauLevenshtein(left: string, right: string): number {
  const leftLen = left.length;
  const rightLen = right.length;
  if (leftLen === 0) return rightLen;
  if (rightLen === 0) return leftLen;
  const matrix = buildInitialMatrix(leftLen, rightLen);

  for (let row = 1; row <= leftLen; row += 1) {
    const prevRow = rowAt(matrix, row - 1);
    const currRow = matrix[row];
    if (currRow === undefined) continue;
    for (let col = 1; col <= rightLen; col += 1) {
      const cost = left.charAt(row - 1) === right.charAt(col - 1) ? 0 : 1;
      let best = Math.min(
        cellAt(prevRow, col) + 1,
        cellAt(currRow, col - 1) + 1,
        cellAt(prevRow, col - 1) + cost,
      );
      if (
        row > 1 &&
        col > 1 &&
        left.charAt(row - 1) === right.charAt(col - 2) &&
        left.charAt(row - 2) === right.charAt(col - 1)
      ) {
        const prevPrevRow = rowAt(matrix, row - 2);
        best = Math.min(best, cellAt(prevPrevRow, col - 2) + 1);
      }
      currRow[col] = best;
    }
  }
  return cellAt(rowAt(matrix, leftLen), rightLen);
}

export function isVisualLookalike(left: string, right: string): boolean {
  if (left === right) return false;
  const minLength = Math.min(left.length, right.length);
  if (minLength < 4) return false;
  const maxDistance = minLength >= 5 ? 2 : 1;
  if (Math.abs(left.length - right.length) > maxDistance) return false;
  return damerauLevenshtein(left, right) <= maxDistance;
}
