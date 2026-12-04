import test from 'node:test';
import assert from 'node:assert/strict';
import { sliderPct, nextEnabledIndex } from '../src/controls';

test('slider fill percent clamps and handles odd ranges', () => {
  assert.equal(sliderPct(5, 0, 10), 50);
  assert.equal(sliderPct(-3, -3, 3), 0);
  assert.equal(sliderPct(99, 0, 10), 100);
  assert.equal(sliderPct(-1, 0, 10), 0);
  assert.equal(sliderPct(1, 1, 1), 0, 'empty range does not divide by zero');
});

test('segmented arrow keys skip disabled cells and wrap', () => {
  const dis = [false, true, false, false];
  assert.equal(nextEnabledIndex(dis, 0, 1), 2);
  assert.equal(nextEnabledIndex(dis, 3, 1), 0);
  assert.equal(nextEnabledIndex(dis, 0, -1), 3);
  assert.equal(nextEnabledIndex([true, true], 0, 1), -1);
});
