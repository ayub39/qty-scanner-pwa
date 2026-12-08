(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GeminiConfig = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_MODEL = "gemini-2.5-flash-lite";

  const modelOptions = Object.freeze([
    Object.freeze({
      id: DEFAULT_MODEL,
      label: "gemini-2.5-flash-lite (stabil, rekomendasi)",
      recommended: true
    }),
    Object.freeze({
      id: "gemini-2.5-flash",
      label: "gemini-2.5-flash (lebih kuat)",
      recommended: false
    }),
    Object.freeze({
      id: "gemini-flash-latest",
      label: "gemini-flash-latest (alias bergerak)",
      recommended: false
    })
  ]);

  const supportedModelIds = Object.freeze(modelOptions.map((option) => option.id));

  const legacyModelMigrations = Object.freeze({
    "gemini-3.1-flash-lite": DEFAULT_MODEL,
    "gemini-2.0-flash": DEFAULT_MODEL,
    "gemini-2.0-flash-001": DEFAULT_MODEL,
    "gemini-2.0-flash-lite": DEFAULT_MODEL,
    "gemini-2.0-flash-lite-001": DEFAULT_MODEL,
    "gemini-1.5-flash": DEFAULT_MODEL,
    "gemini-1.5-flash-001": DEFAULT_MODEL,
    "gemini-1.5-flash-latest": DEFAULT_MODEL,
    "gemini-1.5-flash-8b": DEFAULT_MODEL,
    "gemini-1.5-flash-8b-001": DEFAULT_MODEL,
    "gemini-1.5-flash-8b-latest": DEFAULT_MODEL
  });

  function normalizeModelId(modelId) {
    return String(modelId || "").trim();
  }

  function isSupportedModel(modelId) {
    return supportedModelIds.includes(normalizeModelId(modelId));
  }

  function resolveModel(modelId) {
    const original = normalizeModelId(modelId);

    if (!original) {
      return {
        model: DEFAULT_MODEL,
        previousModel: original,
        migrated: false,
        reason: "empty"
      };
    }

    if (isSupportedModel(original)) {
      return {
        model: original,
        previousModel: original,
        migrated: false,
        reason: "supported"
      };
    }

    if (Object.prototype.hasOwnProperty.call(legacyModelMigrations, original)) {
      return {
        model: legacyModelMigrations[original],
        previousModel: original,
        migrated: true,
        reason: "legacy"
      };
    }

    return {
      model: DEFAULT_MODEL,
      previousModel: original,
      migrated: true,
      reason: "unsupported"
    };
  }

  function shouldFallbackToDefault(modelId, alreadyTriedFallback) {
    return !alreadyTriedFallback && normalizeModelId(modelId) !== DEFAULT_MODEL;
  }

  function hasModelNotFoundMessage(message) {
    const text = String(message || "").toLowerCase();
    if (!text) return false;

    return (
      /models\/[a-z0-9._-]+\s+is\s+not\s+found/.test(text) ||
      /model\s+[a-z0-9._-]+\s+is\s+not\s+found/.test(text) ||
      /model\s+not\s+found/.test(text) ||
      /not\s+found\s+for\s+api\s+version/.test(text) ||
      /not\s+supported\s+for\s+generatecontent/.test(text)
    );
  }

  function isModelUnavailableError(response) {
    const status = Number(response && response.status);
    const error = response && response.data && response.data.error;
    const errorStatus = String((error && error.status) || "").toUpperCase();
    const message = (error && error.message) || "";

    if (status === 404 && (!errorStatus || errorStatus === "NOT_FOUND" || hasModelNotFoundMessage(message))) {
      return true;
    }

    return errorStatus === "NOT_FOUND" && hasModelNotFoundMessage(message);
  }

  return Object.freeze({
    DEFAULT_MODEL,
    modelOptions,
    supportedModelIds,
    legacyModelMigrations,
    isSupportedModel,
    resolveModel,
    shouldFallbackToDefault,
    isModelUnavailableError
  });
});
