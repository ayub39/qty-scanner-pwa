const test = require('node:test');
const assert = require('node:assert/strict');

const GeminiClient = require('../gemini-client.js');

function createStorage(initial) {
  const values = new Map(Object.entries(initial || {}));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    }
  };
}

function response(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  };
}

function malformedJsonResponse(status) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => { throw new SyntaxError('bad json'); }
  };
}

function candidate(text) {
  return {
    candidates: [{
      content: {
        parts: [{ text }]
      }
    }]
  };
}

test('normalizes absent and legacy stored models to gemini-flash-latest', () => {
  const cases = [
    ['absent storage value', {}],
    ['gemini 2.0', { qs_model: 'gemini-2.0-flash' }],
    ['gemini 2.5 flash lite', { qs_model: 'gemini-2.5-flash-lite' }],
    ['gemini 2.5 flash', { qs_model: 'gemini-2.5-flash' }],
    ['invalid gemini 3.1', { qs_model: 'gemini-3.1-flash-lite' }],
    ['arbitrary stale value', { qs_model: 'not-a-real-model' }]
  ];

  for (const [name, initial] of cases) {
    const storage = createStorage(initial);
    assert.equal(GeminiClient.normalizeStoredModel(storage, 'qs_model'), GeminiClient.MODEL, name);
    assert.equal(storage.getItem('qs_model'), GeminiClient.MODEL, name);
  }
});

test('builds the exact v1beta generate-content URL for the supported alias', () => {
  assert.equal(GeminiClient.MODEL, 'gemini-flash-latest');
  assert.equal(
    GeminiClient.buildGenerateContentUrl('AIza key', 'gemini-3.1-flash-lite'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=AIza%20key'
  );
});

test('routes generateContent requests through the alias URL with prompt and image payload', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return response(200, candidate('[4,5,null]'));
  };

  const result = await GeminiClient.generateContent({
    apiKey: 'key',
    model: 'old-model',
    prompt: 'read qty',
    mime: 'image/jpeg',
    base64: 'abc123',
    fetch
  });

  assert.deepEqual(result, [4, 5, null]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=key');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(calls[0].options.headers, { 'Content-Type': 'application/json' });
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.contents[0].parts[0].text, 'read qty');
  assert.deepEqual(body.contents[0].parts[1], { inline_data: { mime_type: 'image/jpeg', data: 'abc123' } });
  assert.deepEqual(body.generationConfig, { temperature: 0, response_mime_type: 'application/json' });
});

test('retries exactly once after an initial 429 and returns the successful quantity array', async () => {
  const calls = [];
  const delays = [];
  let retryEvents = 0;
  const fetch = async () => {
    calls.push(true);
    return calls.length === 1
      ? response(429, { error: { message: 'quota exhausted' } })
      : response(200, candidate('[9,10]'));
  };

  const result = await GeminiClient.generateContent({
    apiKey: 'key',
    prompt: 'prompt',
    mime: 'image/jpeg',
    base64: 'img',
    fetch,
    delay: async (ms) => { delays.push(ms); },
    onRetry: () => { retryEvents += 1; }
  });

  assert.deepEqual(result, [9, 10]);
  assert.equal(calls.length, 2);
  assert.deepEqual(delays, [GeminiClient.RETRY_DELAY_MS]);
  assert.equal(retryEvents, 1);
});

test('exposes a repeated 429 after the single retry', async () => {
  let calls = 0;
  await assert.rejects(
    GeminiClient.generateContent({
      apiKey: 'key',
      prompt: 'prompt',
      mime: 'image/jpeg',
      base64: 'img',
      fetch: async () => {
        calls += 1;
        return response(429, { error: { message: 'still over quota' } });
      },
      delay: async () => {}
    }),
    (error) => {
      assert.equal(error.name, 'GeminiClientError');
      assert.equal(error.code, 'QUOTA_EXHAUSTED');
      assert.equal(error.status, 429);
      assert.equal(error.message, 'still over quota');
      return true;
    }
  );
  assert.equal(calls, 2);
});

test('does not retry 400, 401, or 403 and preserves API messages', async () => {
  for (const status of [400, 401, 403]) {
    let calls = 0;
    await assert.rejects(
      GeminiClient.generateContent({
        apiKey: 'key',
        prompt: 'prompt',
        mime: 'image/jpeg',
        base64: 'img',
        fetch: async () => {
          calls += 1;
          return response(status, { error: { message: `api says ${status}` } });
        },
        delay: async () => { throw new Error('should not delay'); }
      }),
      (error) => {
        assert.equal(error.name, 'GeminiClientError');
        assert.equal(error.code, 'HTTP_ERROR');
        assert.equal(error.status, status);
        assert.equal(error.message, `api says ${status}`);
        return true;
      }
    );
    assert.equal(calls, 1, `status ${status}`);
  }
});

test('distinguishes malformed HTTP JSON from candidate parsing errors', async () => {
  await assert.rejects(
    GeminiClient.generateContent({
      apiKey: 'key',
      prompt: 'prompt',
      mime: 'image/jpeg',
      base64: 'img',
      fetch: async () => malformedJsonResponse(200)
    }),
    { name: 'GeminiClientError', code: 'MALFORMED_HTTP_JSON' }
  );

  assert.throws(
    () => GeminiClient.parseQuantityResponse({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }),
    { name: 'GeminiClientError', code: 'MALFORMED_CANDIDATE_JSON' }
  );
});

test('distinguishes missing candidate text', () => {
  assert.throws(
    () => GeminiClient.parseQuantityResponse({ candidates: [{ content: { parts: [{ other: 'field' }] } }] }),
    { name: 'GeminiClientError', code: 'MISSING_CANDIDATE_TEXT' }
  );
});

test('strictly rejects invalid quantity arrays', () => {
  const invalidPayloads = [
    '{}',
    '[1,"2"]',
    '[1,2.5]',
    '[1,{}]'
  ];

  for (const payload of invalidPayloads) {
    assert.throws(
      () => GeminiClient.parseQuantityResponse(candidate(payload)),
      { name: 'GeminiClientError', code: 'INVALID_QUANTITY_ARRAY' },
      payload
    );
  }
});

test('returns a valid JSON quantity array with integers and nulls', () => {
  assert.deepEqual(GeminiClient.parseQuantityResponse(candidate('[43,43,null,20,43]')), [43, 43, null, 20, 43]);
});
