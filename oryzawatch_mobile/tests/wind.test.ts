// Run with: node --test tests/wind.test.ts   (Node 22.18+ strips TS types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windFlowVector, windLabel } from '../src/utils/wind.ts';

const mag = (v: { dx: number; dy: number }) => Math.hypot(v.dx, v.dy);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test('wind from the north blows the streaks south (down the screen)', () => {
  const v = windFlowVector(0, 10);
  assert.ok(near(v.dx, 0), `dx=${v.dx}`);
  assert.ok(v.dy > 0);
});

test('wind from the east blows the streaks west (left)', () => {
  const v = windFlowVector(90, 10);
  assert.ok(v.dx < 0);
  assert.ok(near(v.dy, 0), `dy=${v.dy}`);
});

test('wind from the south-west blows the streaks north-east', () => {
  const v = windFlowVector(225, 10);
  assert.ok(v.dx > 0);
  assert.ok(v.dy < 0);
});

test('stronger wind moves streaks faster, capped at 40 km/h', () => {
  assert.ok(mag(windFlowVector(0, 40)) > mag(windFlowVector(0, 5)));
  assert.ok(near(mag(windFlowVector(0, 0)), 0.6));
  assert.ok(near(mag(windFlowVector(0, 100)), mag(windFlowVector(0, 40))));
});

test('label shows direction and rounded speed, or Calm', () => {
  assert.equal(windLabel('NE', 11.4), 'NE · 11 km/h');
  assert.equal(windLabel('N', 0.4), 'Calm');
});
