import assert from 'node:assert/strict';
import test from 'node:test';
import { f2lSolved, invert, played, solved } from '../src/cube.js';
import { canonicalCube } from '../src/grip.js';
import { lastLayerCases, lastLayerLooks, LastLayerPractice } from '../src/last-layer.js';

const findCase = id => lastLayerCases.find(item => item.id === id);

test('OLL keeps J Perm’s moves after any initial U adjustment, including in mixed practice', () => {
  const tutorial = {
    line: "F R U R' U' F'",
    elbow: "f R U R' U' f'",
    dot: "F R U R' U' F' f R U R' U' f'",
    sune: "R U R' U R U2 R'",
    antisune: "L' U' L U' L' U2 L",
    'oll-h': "F R U R' U' R U R' U' R U R' U' F'",
    pi: "R U2 R2 U' R2 U' R2 U2 R",
    'oll-u': "R2 D R' U2 R D' R' U2 R'",
    'oll-t': "x L U R' U' L' U R U'",
    'oll-l': "x R' U R D' R' U' R D",
  };
  for (const [id, sequence] of Object.entries(tutorial)) {
    const item = findCase(id);
    const moves = sequence.split(' ');
    assert(canonicalCube(played(item.start, moves)).isSolved(), id);
    for (const alignment of [[], ['U'], ['U2'], ["U'"]]) {
      const start = played(item.start, alignment);
      for (const choice of [item, undefined]) {
        const attempt = new LastLayerPractice();
        attempt.start(start, choice);
        const { hint } = attempt;
        assert.equal(hint.name, item.name);
        assert.deepEqual(hint.notation.slice(-moves.length), moves);
        const setup = hint.notation.slice(0, -moves.length);
        assert(setup.length === 0 || (alignment.length && /^U[2']?$/.test(setup.join(' '))));
        assert.equal(canonicalCube(played(start, hint.notation)).asString(), played(start, hint.moves).asString());
        if (id === 'oll-h') assert.equal(hint.shorthand, [...setup, "F (R U R' U')3 F'"].join(' '));
      }
    }
  }
});

test('all 16 drills show solutions at every alignment from the first turn through review', () => {
  assert.deepEqual(lastLayerLooks.map(look => lastLayerCases.filter(item => item.look === look).length), [3, 7, 2, 4, 0]);
  for (const item of lastLayerCases) {
    for (const alignment of [[], ['U'], ['U2'], ["U'"]]) {
      const start = played(item.start, alignment);
      const description = `${item.id} ${alignment.join(' ')}`;
      assert(f2lSolved(start), description);
      assert.equal(lastLayerLooks.find(look => !look.meets(start)), item.look, description);
      const attempt = new LastLayerPractice();
      attempt.start(start, item, 0);
      const hint = attempt.hint;
      const { moves } = hint;
      assert(moves.every(move => /^[URFDLB][2']?$/.test(move)), description);
      // A user can deviate from the hint as long as they reach the same goal.
      ['R', "R'", ...moves].forEach((move, i) => attempt.turn(move, 100 + i * 10));
      assert(attempt.complete, description);
      assert.equal(attempt.hint, hint);
      assert.equal(attempt.log.turns.length, moves.length + 2, description);
      assert(f2lSolved(attempt.cube));
      if (item.look.id === 'pll-edges') assert(attempt.cube.isSolved());
    }
  }
});

test('mixed last layer times each look and requires final top alignment when needed', () => {
  const algorithms = ['line', 'sune', 'y-perm', 'ua'].map(id => findCase(id).moves);
  const start = played(solved, ['U', ...invert(algorithms.flat())]);
  const attempt = new LastLayerPractice();
  attempt.start(start, undefined, 0);
  let local = 0;
  for (const [index, algorithm] of algorithms.entries()) {
    assert.equal(attempt.look, lastLayerLooks[index]);
    assert.equal(attempt.hint.turnOffset, attempt.log.turns.length);
    assert.deepEqual(attempt.hint.moves, algorithm);
    local += 100;
    for (const move of algorithm) attempt.turn(move, local += 20);
  }
  assert.equal(attempt.look.id, 'align');
  assert(!attempt.cube.isSolved());
  assert.deepEqual(attempt.hint.moves, ["U'"]);
  attempt.turn("U'", local + 120);
  assert(attempt.complete);
  assert(attempt.cube.isSolved());
  assert.equal(attempt.steps.length, 5);
  assert.deepEqual(attempt.timing(), { think: 5 * 120, execution: (algorithms.flat().length - 4) * 20 });
});

test('mixed last layer skips already completed looks without adding time', () => {
  const item = findCase('ua');
  const attempt = new LastLayerPractice();
  attempt.start(item.start, undefined, 0);
  assert.equal(attempt.look, item.look);
  item.moves.forEach((move, i) => attempt.turn(move, 100 + i * 10));
  assert(attempt.complete);
  assert.deepEqual(attempt.steps.map(step => Boolean(step.skipped)), [true, true, true, false, true]);
  assert.deepEqual(attempt.timing(), { think: 100, execution: (item.moves.length - 1) * 10 });
});
