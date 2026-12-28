import { Cube, f2lSolved, invert, played, simplify, solved } from './cube.js';
import { getGrip, gripMove } from './grip.js';
import { solutionFaceTurns } from './solution-progress.js';
import { elapsedBetween, RecordedTurns } from './solve-session.js';

const topPieces = [0, 1, 2, 3];
const topTurns = [[], ['U'], ['U2'], ["U'"]];
const edgesOriented = cube => topPieces.every(i => cube.eo[i] === 0);
const topOriented = cube => edgesOriented(cube) && topPieces.every(i => cube.co[i] === 0);
const cornersPermuted = cube => topOriented(cube) && topPieces.every(i => cube.cp[i] === (cube.cp[0] + i) % 4);
const edgesPermuted = cube => cornersPermuted(cube) && topPieces.every(i => cube.ep[i] === cube.cp[i]);

export const lastLayerLooks = [
  { id: 'oll-edges', phase: 'oll', title: 'Make the yellow cross', label: 'Orient edges', meets: edgesOriented },
  { id: 'oll-corners', phase: 'oll', title: 'Finish the yellow face', label: 'Orient corners', meets: topOriented },
  { id: 'pll-corners', phase: 'pll', title: 'Place the corners', label: 'Permute corners', meets: cornersPermuted },
  { id: 'pll-edges', phase: 'pll', title: 'Place the edges', label: 'Permute edges', meets: edgesPermuted },
  { id: 'align', title: 'Align the top layer', label: 'Final U turn', meets: cube => cube.isSolved() },
];

const grips = ['UF', 'UR', 'UB', 'UL'].map(getGrip);
const makeCase = (id, name, lookIndex, algorithm) => {
  const look = lastLayerLooks[lookIndex];
  const expanded = algorithm.replace(/\(([^)]+)\)(\d+)/g, (_, group, count) => Array(Number(count)).fill(group).join(' '));
  const notation = expanded.split(' ');
  const moves = solutionFaceTurns(notation).filter(Boolean);
  return {
    id, name, look, moves, notation, shorthand: expanded === algorithm ? undefined : algorithm,
    start: played(solved, invert(moves)),
    // Align OLL with U turns so the tutorial sequence always uses the same grip.
    variants: look.phase === 'oll' ? [moves] : grips.map(grip => moves.map(move => gripMove(move, grip))),
  };
};

// OLL follows J Perm's 2-look tutorial: https://youtu.be/GhmYBgLoQQg
export const lastLayerCases = [
  makeCase('line', 'Line', 0, "F R U R' U' F'"),
  makeCase('elbow', 'L-shape', 0, "f R U R' U' f'"),
  makeCase('dot', 'Dot', 0, "F R U R' U' F' f R U R' U' f'"),
  makeCase('sune', 'Sune', 1, "R U R' U R U2 R'"),
  makeCase('antisune', 'Antisune', 1, "L' U' L U' L' U2 L"),
  makeCase('oll-h', 'H', 1, "F (R U R' U')3 F'"),
  makeCase('pi', 'Pi', 1, "R U2 R2 U' R2 U' R2 U2 R"),
  makeCase('oll-u', 'U (Headlights)', 1, "R2 D R' U2 R D' R' U2 R'"),
  makeCase('oll-t', 'T (Chameleon)', 1, "x L U R' U' L' U R U'"),
  makeCase('oll-l', 'L (Bowtie)', 1, "x R' U R D' R' U' R D"),
  makeCase('t-perm', 'Adjacent swap (T perm)', 2, "R U R' U' R' F R2 U' R' U' R U R' F'"),
  makeCase('y-perm', 'Diagonal swap (Y perm)', 2, "F R U' R' U' R U R' F' R U R' U' R' F R F'"),
  makeCase('ua', 'Ua perm', 3, "R U' R U R U R U' R' U' R2"),
  makeCase('ub', 'Ub perm', 3, "R2 U R U R' U' R' U' R' U R'"),
  makeCase('pll-h', 'H perm', 3, 'R2 U2 R U2 R2 U2 R2 U2 R U2 R2'),
  makeCase('z', 'Z perm', 3, "R' U' R U' R U R U' R' U R U R2 U' R' U2"),
];

const reached = (look, cube) => f2lSolved(cube) && look.meets(cube);
const randomIndex = length => Math.floor(Math.random() * length);

export function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function caseStart(item, varyAlignment) {
  return played(item.start, varyAlignment ? topTurns[randomIndex(topTurns.length)] : []);
}

const odd = permutation => permutation.reduce((count, piece, i) =>
  count + permutation.slice(i + 1).filter(other => other < piece).length, 0) % 2;

export function mixedLastLayerStart() {
  let cube;
  do {
    const corners = shuffled(topPieces);
    const edges = shuffled(topPieces);
    if (odd(corners) !== odd(edges)) [edges[0], edges[1]] = [edges[1], edges[0]];
    const twists = [randomIndex(3), randomIndex(3), randomIndex(3)];
    const flips = [randomIndex(2), randomIndex(2), randomIndex(2)];
    cube = new Cube();
    cube.cp.splice(0, 4, ...corners);
    cube.ep.splice(0, 4, ...edges);
    cube.co.splice(0, 4, ...twists, (6 - twists.reduce((sum, value) => sum + value)) % 3);
    cube.eo.splice(0, 4, ...flips, flips.reduce((sum, value) => sum + value) % 2);
  } while (edgesPermuted(cube));
  return cube;
}

function topAdjustment(cube) {
  return topTurns.find(turns => played(cube, turns).isSolved());
}

export function lastLayerHint(look, start, item) {
  if (look.id === 'align') return { name: look.title, moves: topAdjustment(start) };
  const cases = item ? [item] : lastLayerCases.filter(candidate => candidate.look === look);
  for (const setup of topTurns) {
    const aligned = played(start, setup);
    for (const candidate of cases) {
      for (const moves of candidate.variants) {
        const end = played(aligned, moves);
        if (!reached(look, end)) continue;
        if (look.phase === 'oll') {
          return {
            name: candidate.name, moves: [...setup, ...moves], notation: [...setup, ...candidate.notation],
            shorthand: candidate.shorthand && [...setup, candidate.shorthand].join(' '),
          };
        }
        const solution = [...setup, ...moves];
        if (look.id === 'pll-edges') {
          // A standalone drill includes alignment. Mixed practice shows it as the next step.
          if (item) return { name: candidate.name, moves: simplify([...solution, ...topAdjustment(end)]) };
          if (solution.at(-1).startsWith('U')) solution.pop();
        }
        return { name: candidate.name, moves: solution };
      }
    }
  }
}

export class LastLayerPractice {
  start(cube, item, local = performance.now()) {
    this.cube = cube.clone();
    this.item = item;
    this.log = new RecordedTurns(cube, { local });
    this.looks = item ? [item.look] : lastLayerLooks;
    this.steps = [];
    this.hint = undefined;
    this.interruption = '';
    this.index = 0;
    this.advance({ local });
  }

  get look() { return this.looks[this.index]; }
  get goal() { return this.item?.look.id === 'pll-edges' ? lastLayerLooks.at(-1) : this.look; }
  get complete() { return !this.look; }

  timing(now) {
    const current = this.log.timing(this.stepStart);
    if (!this.complete && !this.interruption && now !== undefined) {
      const first = this.log.turns[this.stepStart];
      if (first) current.execution = elapsedBetween(first, { local: now });
      else current.think = elapsedBetween(this.stepAt, { local: now });
    }
    for (const step of this.steps) {
      if (step.skipped) continue;
      current.think += step.think;
      current.execution += step.execution;
    }
    return { think: current.think, execution: current.execution };
  }

  advance(mark) {
    while (this.look && reached(this.goal, this.cube)) {
      this.steps.push({ look: this.look, skipped: true });
      this.index++;
    }
    this.stepAt = mark;
    this.stepStart = this.log.turns.length;
    // Keep the final solution visible for comparison with the recorded turns.
    if (this.look) {
      this.hint = lastLayerHint(this.look, this.cube, this.item);
      this.hint.turnOffset = this.stepStart;
    }
  }

  turn(move, local, device) {
    if (this.interruption || this.complete) return;
    const before = this.cube.clone();
    const mark = { local, device };
    this.cube.move(move);
    this.log.add({ move, ...mark });
    if (reached(this.goal, this.cube)) {
      this.steps.push({ look: this.look, ...this.log.timing(this.stepStart) });
      this.index++;
      this.advance(mark);
    }
    return { before, move, local, device };
  }
}
