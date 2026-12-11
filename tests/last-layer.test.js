import assert from 'node:assert/strict';
import test from 'node:test';
import { f2lSolved, invert, played, solved } from '../src/cube.js';
import { lastLayerCases, lastLayerLooks, LastLayerPractice } from '../src/last-layer.js';

const findCase = id => lastLayerCases.find(item => item.id === id);

test('all 16 drills start at the correct look and offer a hint at every top alignment', () => {
  assert.deepEqual(lastLayerLooks.map(look => lastLayerCases.filter(item => item.look === look).length), [3, 7, 2, 4, 0]);
  for (const item of lastLayerCases) {
    for (const alignment of [[], ['U'], ['U2'], ["U'"]]) {
      const start = played(item.start, alignment);
      const description = `${item.id} ${alignment.join(' ')}`;
      assert(f2lSolved(start), description);
      assert.equal(lastLayerLooks.find(look => !look.meets(start)), item.look, description);
      const attempt = new LastLayerPractice();
      attempt.start(start, item, 0);
      attempt.reveal();
      const { moves } = attempt.hint;
      assert(moves.every(move => /^[URFDLB][2']?$/.test(move)), description);
      // A user can deviate from the hint as long as they reach the same goal.
      ['R', "R'", ...moves].forEach((move, i) => attempt.turn(move, 100 + i * 10));
      assert(attempt.complete, description);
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
    local += 100;
    for (const move of algorithm) attempt.turn(move, local += 20);
  }
  assert.equal(attempt.look.id, 'align');
  assert(!attempt.cube.isSolved());
  attempt.reveal();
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
