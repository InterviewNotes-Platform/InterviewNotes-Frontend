import "server-only";
import type { FlowNodeBox, LayoutPoint } from "./layout";

/**
 * The orthogonal re-router (RD-1 §6b item 3): edges that change wrap row or carry more than 13 spline
 * points — and edges off the main path, drawn only while active — route around the boxes on a 6 px grid,
 * never through one. A* with a turn cost and a small penalty for running along an already-routed line;
 * ports follow relative position, a row-changing edge leaves at the bottom and enters at the top, and a
 * blocked port tries the other sides. Corners round at an 18 px radius when the path is drawn.
 */

const CELL = 6;
const INFLATE = 8;
const MARGIN = 48;
const TURN_COST = 5;
const ALONG_PENALTY = 3;
// The lane rule of 8095571141: two lines either share one track (the exact same cells, read as one line)
// or stay at least 8 px apart over any run longer than 24 px. Adjacent cells are exactly 6 px apart —
// inside the forbidden band — so a cell NEXT to a routed line must cost far more than sharing the line's
// own track. Twenty per cell makes a parallel run 1 cell over cost more than almost any detour while a
// perpendicular crossing pays it only twice.
const NEAR_PENALTY = 20;
const CORNER_RADIUS = 18;

type Direction = "right" | "down" | "left" | "up";
const DIRECTIONS: Direction[] = ["right", "down", "left", "up"];
const STEP: Record<Direction, [number, number]> = { right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] };

export type Port = "top" | "bottom" | "left" | "right";

interface Grid {
   cols: number;
   rows: number;
   blocked: Uint8Array;
   along: Uint8Array;
   ox: number;
   oy: number;
}

function buildGrid(boxes: FlowNodeBox[], width: number, height: number, routedLines: LayoutPoint[][]): Grid {
   const ox = -MARGIN;
   const oy = -MARGIN;
   const cols = Math.ceil((width + MARGIN * 2) / CELL);
   const rows = Math.ceil((height + MARGIN * 2) / CELL);
   const blocked = new Uint8Array(cols * rows);
   const along = new Uint8Array(cols * rows);
   const mark = (x: number, y: number, target: Uint8Array) => {
      const cx = Math.floor((x - ox) / CELL);
      const cy = Math.floor((y - oy) / CELL);
      if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) target[cy * cols + cx] = 1;
   };
   for (const box of boxes) {
      // The whole inflated rectangle is an obstacle: no line may pass through a box.
      for (let x = box.x - INFLATE; x <= box.x + box.width + INFLATE; x += CELL / 2)
         for (let y = box.y - INFLATE; y <= box.y + box.height + INFLATE; y += CELL / 2) mark(x, y, blocked);
   }
   for (const line of routedLines) {
      for (let i = 0; i < line.length - 1; i++) {
         const [a, b] = [line[i], line[i + 1]];
         const steps = Math.max(1, Math.ceil((Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / (CELL / 2)));
         for (let step = 0; step <= steps; step++) {
            const x = a.x + ((b.x - a.x) * step) / steps;
            const y = a.y + ((b.y - a.y) * step) / steps;
            // The line's own cells are 2; the ring around them is 1 — unless already the exact track of a
            // line routed earlier, which the cheaper sharing cost must keep. Marking per sample keeps the
            // ring under diagonal segments honest instead of per-endpoint.
            const cx = Math.floor((x - ox) / CELL);
            const cy = Math.floor((y - oy) / CELL);
            for (let dx = -1; dx <= 1; dx++)
               for (let dy = -1; dy <= 1; dy++) {
                  const nx = cx + dx;
                  const ny = cy + dy;
                  if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
                  const cell = ny * cols + nx;
                  const exact = dx === 0 && dy === 0;
                  if (exact) along[cell] = 2;
                  else if (along[cell] === 0) along[cell] = 1;
               }
         }
      }
   }
   return { cols, rows, blocked, along, ox, oy };
}

function portPoint(box: FlowNodeBox, port: Port): LayoutPoint {
   switch (port) {
      case "bottom": return { x: box.x + box.width / 2, y: box.y + box.height };
      case "top": return { x: box.x + box.width / 2, y: box.y };
      case "left": return { x: box.x, y: box.y + box.height / 2 };
      default: return { x: box.x + box.width, y: box.y + box.height / 2 };
   }
}

const PORT_DIRECTION: Record<Port, Direction> = { bottom: "down", top: "up", left: "left", right: "right" };

/** The direction of travel as a route ARRIVES at a port: into the box, opposite the port's outward direction. */
const OPPOSITE_PORT: Record<Port, Direction> = { bottom: "up", top: "down", left: "right", right: "left" };

function astar(grid: Grid, start: LayoutPoint, startDir: Direction, end: LayoutPoint): LayoutPoint[] | null {
   const { cols, rows, blocked, along, ox, oy } = grid;
   const cellOf = (point: LayoutPoint): number => {
      const cx = Math.floor((point.x - ox) / CELL);
      const cy = Math.floor((point.y - oy) / CELL);
      return cx >= 0 && cy >= 0 && cx < cols && cy < rows ? cy * cols + cx : -1;
   };
   const startCell = cellOf(start);
   const endCell = cellOf(end);
   if (startCell < 0 || endCell < 0) return null;
   const ex = endCell % cols;
   const ey = Math.floor(endCell / cols);
   // State: cell × incoming direction, so the turn cost prices corners rather than steps alone.
   const stateCount = cols * rows * 4;
   const cost = new Float64Array(stateCount).fill(Infinity);
   const parent = new Int32Array(stateCount).fill(-1);
   const heuristic = (cell: number) => Math.abs((cell % cols) - ex) + Math.abs(Math.floor(cell / cols) - ey);
   // A binary min-heap: the grid runs to hundreds of thousands of states on a real scene, and a
   // re-sorting array queue costs quadratic time there — measurable as tens of seconds per scene.
   const heap: [number, number][] = [];
   const push = (priority: number, state: number) => {
      heap.push([priority, state]);
      let index = heap.length - 1;
      while (index > 0) {
         const up = (index - 1) >> 1;
         if (heap[up][0] <= heap[index][0]) break;
         [heap[up], heap[index]] = [heap[index], heap[up]];
         index = up;
      }
   };
   const pop = (): [number, number] | undefined => {
      if (heap.length === 0) return undefined;
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
         heap[0] = last;
         let index = 0;
         for (;;) {
            const left = index * 2 + 1;
            const right = left + 1;
            let smallest = index;
            if (left < heap.length && heap[left][0] < heap[smallest][0]) smallest = left;
            if (right < heap.length && heap[right][0] < heap[smallest][0]) smallest = right;
            if (smallest === index) break;
            [heap[smallest], heap[index]] = [heap[index], heap[smallest]];
            index = smallest;
         }
      }
      return top;
   };
   const stateOf = (cell: number, dir: number) => cell * 4 + dir;
   const startDirIndex = DIRECTIONS.indexOf(startDir);
   cost[stateOf(startCell, startDirIndex)] = 0;
   push(heuristic(startCell), stateOf(startCell, startDirIndex));
   let found = -1;
   let guard = stateCount * 2;
   while (heap.length > 0 && guard-- > 0) {
      const popped = pop();
      if (!popped) break;
      const [, state] = popped;
      const cell = Math.floor(state / 4);
      const dirIndex = state % 4;
      if (cell === endCell) {
         found = state;
         break;
      }
      const cx = cell % cols;
      const cy = Math.floor(cell / cols);
      for (let next = 0; next < 4; next++) {
         const [dx, dy] = STEP[DIRECTIONS[next]];
         const nx = cx + dx;
         const ny = cy + dy;
         if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
         const nCell = ny * cols + nx;
         // The port cells themselves are enterable even inside their boxes' inflation — the route
         // begins and ends there — but no other inflated cell ever is: no line may pass through a box.
         if (blocked[nCell] && nCell !== endCell && nCell !== startCell) continue;
         const turn = next === dirIndex ? 0 : TURN_COST;
         const penalty = along[nCell] === 2 ? ALONG_PENALTY : along[nCell] === 1 ? NEAR_PENALTY : 0;
         const nextCost = cost[state] + 1 + turn + penalty;
         const nState = stateOf(nCell, next);
         if (nextCost < cost[nState]) {
            cost[nState] = nextCost;
            parent[nState] = state;
            push(nextCost + heuristic(nCell), nState);
         }
      }
   }
   if (found < 0) return null;
   const cells: number[] = [];
   for (let state = found; state >= 0; state = parent[state]) {
      cells.push(Math.floor(state / 4));
      if (state === stateOf(startCell, startDirIndex)) break;
   }
   cells.reverse();
   const points = cells.map((cell) => ({
      x: ox + (cell % cols) * CELL + CELL / 2,
      y: oy + Math.floor(cell / cols) * CELL + CELL / 2,
   }));
   if (points.length === 0) return null;
   // The path stays in cell centres end to end: substituting the exact mouths here would introduce a
   // diagonal the port-joining cannot see. The caller joints exact ports to these centres with corners.
   return simplify(points);
}

/** Drop collinear middle points so the route reads as corners, not steps. */
function simplify(points: LayoutPoint[]): LayoutPoint[] {
   const out: LayoutPoint[] = [points[0]];
   for (let i = 1; i < points.length - 1; i++) {
      const [prev, here, next] = [out[out.length - 1], points[i], points[i + 1]];
      const straight = (prev.x === here.x && here.x === next.x) || (prev.y === here.y && here.y === next.y);
      if (!straight) out.push(here);
   }
   out.push(points[points.length - 1]);
   return out;
}

/** Choose ports by relative position (§6b item 3): a row-changing edge leaves at the bottom and enters
    at the top; within one row the flow leaves at the right and enters at the left, falling back to the
    other sides when a port is blocked. */
function portOrder(source: FlowNodeBox, target: FlowNodeBox, rowChanging: boolean): [Port, Port][] {
   if (rowChanging) {
      return [
         ["bottom", "top"],
         ["bottom", "left"],
         ["bottom", "right"],
         ["right", "top"],
         ["left", "top"],
         ["bottom", "bottom"],
         ["top", "top"],
      ];
   }
   const forward = target.x + target.width / 2 >= source.x + source.width / 2;
   return forward
      ? [
           ["right", "left"],
           ["right", "top"],
           ["right", "bottom"],
           ["bottom", "left"],
           ["top", "left"],
           ["left", "left"],
        ]
      : [
           ["left", "right"],
           ["left", "top"],
           ["left", "bottom"],
           ["bottom", "right"],
           ["top", "right"],
           ["right", "right"],
        ];
}


/** The corner joining an exact port point to the nearest cell centre without a diagonal jag: horizontal
    leg first for a left or right port, vertical first for a top or bottom one. Null when the two already
    share an axis — the leg then needs no corner — or when the corner would duplicate either point. */
function cornerAt(port: LayoutPoint, direction: Direction, cell: LayoutPoint): LayoutPoint | null {
   if (port.x === cell.x || port.y === cell.y) return null;
   const horizontal = direction === "left" || direction === "right";
   return horizontal ? { x: cell.x, y: port.y } : { x: port.x, y: cell.y };
}

export interface OrthogonalRoute {
   points: LayoutPoint[];
   /** Corner radius for drawing; the path passes no closer than this to any corner point. */
   cornerRadius: number;
}

/** The point just outside a box's inflated padding in the port's direction: the port leg runs from the
    box edge to here in a straight line, and the grid search begins or ends at this corridor mouth, so the
    padding never traps the port itself. Another box may still block the corridor — then the port fails
    and the router tries the next side, exactly as a directly blocked port would. */
function corridorMouth(box: FlowNodeBox, port: Port): LayoutPoint {
   const point = portPoint(box, port);
   const out = INFLATE + CELL;
   switch (port) {
      case "bottom": return { x: point.x, y: point.y + out };
      case "top": return { x: point.x, y: point.y - out };
      case "left": return { x: point.x - out, y: point.y };
      default: return { x: point.x + out, y: point.y };
   }
}

/**
 * Route one edge orthogonally around the boxes. Returns null when no port pair finds a path — the
 * caller then draws nothing rather than a line through a box (§6b: no line may pass through a box,
 * and a figure that cannot route still shows its text list).
 */
export function routeOrthogonal(
   source: FlowNodeBox,
   target: FlowNodeBox,
   boxes: FlowNodeBox[],
   width: number,
   height: number,
   routedLines: LayoutPoint[][],
   rowChanging: boolean,
): OrthogonalRoute | null {
   const grid = buildGrid(boxes, width, height, routedLines);
   for (const [sourcePort, targetPort] of portOrder(source, target, rowChanging)) {
      const start = portPoint(source, sourcePort);
      const end = portPoint(target, targetPort);
      const mouthA = corridorMouth(source, sourcePort);
      const mouthB = corridorMouth(target, targetPort);
      const path = astar(grid, mouthA, PORT_DIRECTION[sourcePort], mouthB);
      if (path && path.length >= 2) {
         // The port legs are axis-aligned by construction; the grid path runs through cell centres, so each
         // joint takes an explicit corner or the line would jag diagonally for a pixel or two.
         const full = simplify([start, cornerAt(start, PORT_DIRECTION[sourcePort], path[0]), ...path, cornerAt(end, OPPOSITE_PORT[targetPort], path[path.length - 1]), end].filter((point): point is LayoutPoint => point !== null));
         return { points: full, cornerRadius: CORNER_RADIUS };
      }
   }
   return null;
}
