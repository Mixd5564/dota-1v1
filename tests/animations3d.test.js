import test from 'node:test';
import assert from 'node:assert/strict';
import { attackPose } from '../src/render3d/animations3d.js';

test('attack pose distinguishes windup, launch and cancellation', () => {
  const unit = { attackPoint: .4, attackCooldown: 1, cooldownRemaining: 0, windupRemaining: .1 };
  assert.equal(attackPose(unit), -.75);
  unit.windupRemaining = null;
  assert.equal(attackPose(unit), 0);
  unit.cooldownRemaining = 1;
  assert.equal(attackPose(unit), 1);
});
