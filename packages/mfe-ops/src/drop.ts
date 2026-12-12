/** Column a kanban drag lands in, from where it started and how far it moved. */
export const dropColumn = (from: number, dx: number, colWidth: number, cols: number) =>
  colWidth > 0
    ? Math.max(0, Math.min(cols - 1, Math.floor((from * colWidth + colWidth / 2 + dx) / colWidth)))
    : from;
