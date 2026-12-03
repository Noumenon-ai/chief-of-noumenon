// Notification rows show plain, short text: no Markdown markers, no walls of text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationText } from "./notification-text.ts";

test("Markdown markers are removed and the words kept", () => {
  assert.equal(notificationText("**Shabbat in Miami (checked today on Hebcal)** - **Candle lighting:** Friday, **5:11 PM**"),
    "Shabbat in Miami (checked today on Hebcal) - Candle lighting: Friday, 5:11 PM");
  assert.equal(notificationText("# Done\n- first\n- second\n1. third"), "Done first second third");
  assert.equal(notificationText("Run `npm test` and see [the log](https://example.test/log)"), "Run npm test and see the log");
  assert.equal(notificationText("_quiet_ and *loud* words"), "quiet and loud words");
  assert.equal(notificationText("```sh\ncurl -sS https://example.test\n```"), "curl -sS https://example.test");
});

test("Hebrew, snake_case and arithmetic are left alone", () => {
  assert.equal(notificationText("פרשת וישלח: הדלקת נרות 17:11"), "פרשת וישלח: הדלקת נרות 17:11");
  assert.equal(notificationText("set max_time_seconds to 2 * 3 * 4"), "set max_time_seconds to 2 * 3 * 4");
});

test("long text is cut on a word with an ellipsis, short text is not", () => {
  const long = "curl -sS --max-time 20 " + "https://example.test/shabbat?city=miami&week=next ".repeat(12);
  const out = notificationText(long, 120);
  assert.ok(out.length <= 121 && out.endsWith("…"), out);
  assert.ok(!out.slice(0, -1).endsWith(" "));
  assert.equal(notificationText("short", 120), "short");
});

test("anything that is not text becomes empty, and markup is never produced", () => {
  for (const value of [null, undefined, 7, {}, []]) assert.equal(notificationText(value), "");
  assert.equal(notificationText("<img src=x onerror=alert(1)> **hi**"), "<img src=x onerror=alert(1)> hi");
});
