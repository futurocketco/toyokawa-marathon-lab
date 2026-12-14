// Greedy label placement: items come in order of importance, a label that would cover an earlier one is hidden.
const BLOCKED = []; // screen boxes used so far in this pass
/** `taken`: boxes already covered by panels. */
export function startPass(taken = []) { BLOCKED.length = 0; BLOCKED.push(...taken); }
/** True when the box (CSS px) is free; it is then taken. */
export function takeBox(x, y, w, h) {
  for (const b of BLOCKED) if (x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1]) return false;
  BLOCKED.push([x, y, w, h]);
  return true;
}
