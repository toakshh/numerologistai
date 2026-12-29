import test from "node:test";
import assert from "node:assert/strict";
import { visitor } from "../address.js";

const ME = "203.0.113.9", CF = "172.70.1.5", IN = "10.21.3.4";
test("the visitor is found however many proxies the host uses", () => {
  assert.equal(visitor("127.0.0.1", `${ME}, ${CF}, ${IN}`), ME); // Render
  assert.equal(visitor(IN, `${ME}, ${CF}`), ME); assert.equal(visitor(IN, `${ME}, ${IN}`), ME); assert.equal(visitor("::ffff:10.0.0.2", ME), ME);
  assert.equal(visitor("::1", `2001:db8::7, ${IN}`), "2001:db8::7");
});
test("two visitors never look the same, and made-up addresses are ignored", () => {
  assert.notEqual(visitor(IN, `${ME}, ${CF}, ${IN}`), visitor(IN, `198.51.100.4, ${CF}, ${IN}`));
  assert.equal(visitor(IN, `1.1.1.1, 8.8.8.8, ${ME}, ${CF}, ${IN}`), ME); // the first two were typed by the visitor
  assert.equal(visitor(IN, `1.2.3.4, ${CF}, 172.70.9.9, ${IN}`), CF); // someone sending through Cloudflare can't hide behind a made-up address
  assert.equal(visitor(ME, "1.2.3.4"), ME); // no proxy at all: the header is just talk
  assert.equal(visitor(IN, `<script>, ${ME}`), ME); assert.equal(visitor(IN, "nonsense"), IN); assert.equal(visitor("127.0.0.1", undefined), "127.0.0.1"); assert.equal(visitor(undefined, ME), "unknown");
});
