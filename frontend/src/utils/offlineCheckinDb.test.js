import test from 'node:test';
import assert from 'node:assert/strict';

function extractPayloadCode(rawPayload) {
  if (!rawPayload) return "";
  let trimmed = String(rawPayload).trim();

  // 1. If payload is JSON format, e.g. {"ticketCode":"...", "qrToken":"..."}
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      return parsed.qrToken || parsed.ticketCode || parsed.code || parsed.ticketId || trimmed;
    } catch {
      // ignore
    }
  }

  // 2. If payload is URL format, e.g. https://...
  if (trimmed.includes("://") || trimmed.includes("?") || (trimmed.includes("/") && !trimmed.includes("{"))) {
    try {
      const url = new URL(trimmed.includes("://") ? trimmed : `https://dummy.local/${trimmed}`);
      const codeParam = url.searchParams.get("code") || url.searchParams.get("token") || url.searchParams.get("qrToken");
      if (codeParam) return codeParam.trim();
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length > 0) {
        return segments[segments.length - 1].trim();
      }
    } catch {
      // ignore
    }
  }

  // 3. If payload has ticketCode:token or ticketCode_token prefix (and not a URL scheme)
  if (trimmed.includes(":") && !trimmed.includes("://")) {
    const prefix = trimmed.split(":")[0].trim();
    if (prefix) return prefix;
  }

  return trimmed;
}

function checkGateAllowed(allowedTypes, ticketZone) {
  if (!allowedTypes || allowedTypes.length === 0) return true;
  return allowedTypes.some(
    (at) =>
      at.toLowerCase() === ticketZone.toLowerCase() ||
      ticketZone.toLowerCase().includes(at.toLowerCase()) ||
      at.toLowerCase().includes(ticketZone.toLowerCase())
  );
}

test('extractPayloadCode handles raw plain code', () => {
  assert.equal(extractPayloadCode('TKT-12345'), 'TKT-12345');
});

test('extractPayloadCode extracts from JSON payload', () => {
  const json = JSON.stringify({ ticketCode: 'TKT-999', qrToken: 'TOKEN-ABC' });
  assert.equal(extractPayloadCode(json), 'TOKEN-ABC');
});

test('extractPayloadCode extracts prefix before colon', () => {
  assert.equal(extractPayloadCode('TKT-VIP-001:signed_token_xyz'), 'TKT-VIP-001');
});

test('extractPayloadCode extracts code query param from URL', () => {
  assert.equal(extractPayloadCode('https://concertshield.local/checkin?code=TKT-URL-01'), 'TKT-URL-01');
});

test('extractPayloadCode extracts pathname segment from URL', () => {
  assert.equal(extractPayloadCode('https://concertshield.local/tickets/TKT-PATH-99'), 'TKT-PATH-99');
});

test('checkGateAllowed permits matching VIP zone', () => {
  assert.equal(checkGateAllowed(['VIP', 'VVIP'], 'VIP Zone A'), true);
});

test('checkGateAllowed denies non-matching General ticket at VIP gate', () => {
  assert.equal(checkGateAllowed(['VIP'], 'General Admission'), false);
});

test('checkGateAllowed permits all when allowedTypes is empty', () => {
  assert.equal(checkGateAllowed([], 'General Admission'), true);
});
