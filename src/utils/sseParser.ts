/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ParsedSseEvent {
  eventType: string;
  data: any;
  rawData: string;
}

/**
 * Parses complete SSE event frames from an accumulated buffer.
 * Supports LF (`\n\n`) and CRLF (`\r\n\r\n`), skips heartbeat comments (`:...`),
 * and preserves any incomplete trailing frame in `remainder` unless `flush` is true.
 */
export function parseSseEventsFromBuffer(
  buffer: string,
  flush = false
): { events: ParsedSseEvent[]; remainder: string } {
  const normalized = (buffer || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = flush ? '' : blocks.pop() || '';
  const events: ParsedSseEvent[] = [];

  for (const block of blocks) {
    const trimmedBlock = block.trim();
    if (!trimmedBlock) continue;

    let eventType = 'message';
    const dataLines: string[] = [];

    for (const rawLine of block.split('\n')) {
      const line = rawLine.trimEnd();
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim() || 'message';
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) continue;
    const rawData = dataLines.join('\n').trim();
    if (!rawData) continue;

    try {
      const data = JSON.parse(rawData);
      events.push({ eventType, data, rawData });
    } catch {
      // Ignore malformed non-JSON frame so partial noise doesn't abort valid events
    }
  }

  return { events, remainder };
}
