(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GeminiClient = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MODEL = "gemini-flash-latest";
  const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
  const RETRY_DELAY_MS = 15000;

  class GeminiClientError extends Error {
    constructor(message, options) {
      super(message);
      this.name = "GeminiClientError";
      this.code = options?.code || "GEMINI_ERROR";
      if (options?.status !== undefined) this.status = options.status;
      if (options?.details !== undefined) this.details = options.details;
    }
  }

  function normalizeModelValue() {
    return MODEL;
  }

  function normalizeStoredModel(storage, key) {
    if (!storage || !key) return MODEL;
    const current = storage.getItem(key);
    if (current !== MODEL) storage.setItem(key, MODEL);
    return MODEL;
  }

  function buildGenerateContentUrl(apiKey, model) {
    const normalizedModel = normalizeModelValue(model);
    return `${API_BASE}/${encodeURIComponent(normalizedModel)}:generateContent?key=${encodeURIComponent(apiKey || "")}`;
  }

  function buildGenerateContentBody(prompt, image) {
    return {
      contents: [{
        parts: [
          { text: prompt },
          { inline_data: { mime_type: image.mime, data: image.base64 } }
        ]
      }],
      generationConfig: { temperature: 0, response_mime_type: "application/json" }
    };
  }

  async function readJsonResponse(response) {
    try {
      return await response.json();
    } catch (error) {
      throw new GeminiClientError("Gemini response was not valid JSON.", {
        code: "MALFORMED_HTTP_JSON",
        status: response?.status,
        details: error
      });
    }
  }

  function httpErrorMessage(status, data) {
    const apiMessage = data?.error?.message;
    if (apiMessage) return apiMessage;
    return `HTTP ${status}`;
  }

  async function requestOnce(fetchImpl, url, body) {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await readJsonResponse(response);
    return { response, data };
  }

  async function generateContent(options) {
    const fetchImpl = options?.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!fetchImpl) {
      throw new GeminiClientError("Fetch is not available.", { code: "FETCH_UNAVAILABLE" });
    }

    const delay = options?.delay || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const retryDelayMs = options?.retryDelayMs ?? RETRY_DELAY_MS;
    const onRetry = options?.onRetry || (() => {});
    const url = buildGenerateContentUrl(options?.apiKey, options?.model);
    const body = options?.body || buildGenerateContentBody(options?.prompt || "", {
      mime: options?.mime,
      base64: options?.base64
    });

    let attempt = 0;
    while (attempt < 2) {
      attempt += 1;
      const { response, data } = await requestOnce(fetchImpl, url, body);
      if (response.ok) return parseQuantityResponse(data);

      if (response.status === 429 && attempt === 1) {
        onRetry({ status: response.status, delayMs: retryDelayMs, data });
        await delay(retryDelayMs);
        continue;
      }

      throw new GeminiClientError(httpErrorMessage(response.status, data), {
        code: response.status === 429 ? "QUOTA_EXHAUSTED" : "HTTP_ERROR",
        status: response.status,
        details: data
      });
    }

    throw new GeminiClientError("Gemini request failed after retry.", { code: "RETRY_EXHAUSTED" });
  }

  function extractCandidateText(data) {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return "";
    return parts.map((part) => typeof part.text === "string" ? part.text : "").join("");
  }

  function validateQuantityArray(value) {
    if (!Array.isArray(value)) {
      throw new GeminiClientError("Gemini did not return a JSON quantity array.", {
        code: "INVALID_QUANTITY_ARRAY"
      });
    }
    value.forEach((item, index) => {
      if (item !== null && !Number.isInteger(item)) {
        throw new GeminiClientError(`Gemini returned an invalid quantity at position ${index + 1}.`, {
          code: "INVALID_QUANTITY_ARRAY",
          details: { index, value: item }
        });
      }
    });
    return value;
  }

  function parseQuantityResponse(data) {
    const text = extractCandidateText(data).trim();
    if (!text) {
      throw new GeminiClientError("Gemini response did not include candidate text.", {
        code: "MISSING_CANDIDATE_TEXT",
        details: data
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new GeminiClientError("Gemini candidate text was not valid JSON.", {
        code: "MALFORMED_CANDIDATE_JSON",
        details: { text, error }
      });
    }

    return validateQuantityArray(parsed);
  }

  return {
    MODEL,
    API_BASE,
    RETRY_DELAY_MS,
    GeminiClientError,
    normalizeModelValue,
    normalizeStoredModel,
    buildGenerateContentUrl,
    buildGenerateContentBody,
    generateContent,
    parseQuantityResponse,
    validateQuantityArray
  };
});
