import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSseEventsFromBuffer } from './sseParser';

test('parseSseEventsFromBuffer handles CRLF, keepalive comments, and split chunks', () => {
  const chunk1 = ': stream-open\r\n\r\nevent: chunk\r\ndata: {"text":"Hal';
  const r1 = parseSseEventsFromBuffer(chunk1, false);
  assert.equal(r1.events.length, 0);
  assert.equal(r1.remainder, 'event: chunk\ndata: {"text":"Hal');

  const chunk2 = `${r1.remainder}o"}\r\n\r\n: keepalive\r\n\r\nevent: script\r\ndata: {"script":{"id":"s1","title":"Konsep #1"}}\r\n\r\n`;
  const r2 = parseSseEventsFromBuffer(chunk2, false);
  assert.equal(r2.events.length, 2);
  assert.equal(r2.events[0].eventType, 'chunk');
  assert.equal(r2.events[0].data.text, 'Halo');
  assert.equal(r2.events[1].eventType, 'script');
  assert.equal(r2.events[1].data.script.id, 's1');
  assert.equal(r2.remainder, '');
});

test('parseSseEventsFromBuffer flushes trailing incomplete frame without double newline', () => {
  const trailing = 'event: done\ndata: {"scripts":[{"id":"s1"}]}';
  const rUnflushed = parseSseEventsFromBuffer(trailing, false);
  assert.equal(rUnflushed.events.length, 0);

  const rFlushed = parseSseEventsFromBuffer(trailing, true);
  assert.equal(rFlushed.events.length, 1);
  assert.equal(rFlushed.events[0].eventType, 'done');
  assert.equal(rFlushed.events[0].data.scripts.length, 1);
});

test('parseSseEventsFromBuffer preserves status and error payload on event: error', () => {
  const payload = 'event: error\ndata: {"error":"Kuota habis","status":429,"isQuota":true}\n\n';
  const parsed = parseSseEventsFromBuffer(payload, false);
  assert.equal(parsed.events.length, 1);
  assert.equal(parsed.events[0].eventType, 'error');
  assert.equal(parsed.events[0].data.status, 429);
  assert.equal(parsed.events[0].data.isQuota, true);
});
