// The keyboard check behind the phone layout: a keyboard counts, a toolbar change does not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { keyboardOpen } from "./keyboard.ts";

test("a keyboard that takes a third of the screen counts", () => {
  assert.equal(keyboardOpen(420, 760), true);
  assert.equal(keyboardOpen(300, 640), true);
});

test("a toolbar hiding, a small change or no change does not", () => {
  assert.equal(keyboardOpen(760, 760), false);
  assert.equal(keyboardOpen(704, 760), false);
  assert.equal(keyboardOpen(620, 760), false);
});

test("a short desktop window is not a keyboard, and bad numbers are safe", () => {
  assert.equal(keyboardOpen(500, 500), false);
  for (const [a, b] of [[0, 760], [NaN, 760], [420, 0], [-1, -1]]) assert.equal(keyboardOpen(a, b), false);
});
