// The rules behind "Jump to latest": who moved, the person or the page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STICK_DISTANCE_PX, followsAfterScroll, showJump } from "./follow.ts";

test("near the end the view follows, whatever happened before", () => {
  assert.equal(followsAfterScroll(false, 500, 900, 0), true);
  assert.equal(followsAfterScroll(false, 900, 880, STICK_DISTANCE_PX - 1), true);
  assert.equal(followsAfterScroll(true, 0, 0, 10), true);
});

test("content that grew or a view that shrank is not the person scrolling away", () => {
  // The greeting of an empty chat grew under an unchanged position (a short phone screen).
  assert.equal(followsAfterScroll(true, 89, 89, 691), true);
  // The view moved down to follow and more content arrived before the scroll was reported.
  assert.equal(followsAfterScroll(true, 40, 89, 400), true);
  // A sub-pixel difference is not a move.
  assert.equal(followsAfterScroll(true, 100, 99.5, 300), true);
});

test("moving up, away from the end, stops following", () => {
  assert.equal(followsAfterScroll(true, 2852, 0, 2852), false);
  assert.equal(followsAfterScroll(true, 2852, 2700, STICK_DISTANCE_PX), false);
});

test("once away, moving down without reaching the end stays away", () => {
  assert.equal(followsAfterScroll(false, 0, 600, 2000), false);
  assert.equal(followsAfterScroll(false, 600, 600, 2000), false);
});

test("the jump control needs a message to jump to", () => {
  assert.equal(showJump(true, false), true);
  assert.equal(showJump(true, true), false, "an empty conversation has nothing to jump to");
  assert.equal(showJump(false, false), false, "a thread at its end has nothing to jump to");
  assert.equal(showJump(false, true), false);
});
