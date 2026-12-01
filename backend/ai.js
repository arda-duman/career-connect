// ===== Shared Gemini (Google) helper =====
// Both AI features (the recruiter's resume review and the seeker's job matches)
// call Google's Gemini through this one module, so the API key, the model and
// the error handling live in a single place.
//
// Setup (see backend/.env.example):
//   GEMINI_API_KEY   a free key from https://aistudio.google.com/app/apikey   (required)
//   GEMINI_MODEL     the model to use                                         (optional)
//
// The key is read on the server only. It is never sent to the browser.

const { GoogleGenAI } = require("@google/genai");

// The model can be changed in .env without touching the code. The default is a
// small, fast model on the free tier, which is plenty for summaries and ranking.
// If your key can't use it, set GEMINI_MODEL to one it can.
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

// Config "variants" from richest to plainest. JSON mode guarantees valid JSON;
// thinkingBudget 0 stops newer flash models from spending the output budget on
// internal "thinking" (which can truncate or empty the answer, and is slower).
// Not every model accepts every option, so complete() tries these in order and
// remembers the first that works (variantIndex) for the rest of this run.
const CONFIG_VARIANTS = [
  (base) => ({ ...base, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } }),
  (base) => ({ ...base, responseMimeType: "application/json" }),
  (base) => ({ ...base, thinkingConfig: { thinkingBudget: 0 } }),
  (base) => ({ ...base }),
];
let variantIndex = 0;

// Accept either name, so GEMINI_API_KEY or GOOGLE_API_KEY both work.
function apiKey() {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
}

// One error type for everything that can go wrong, each with the HTTP status
// the route should send back. This is what makes the "failure-handling
// behaviour" required by the spec consistent across both features.
class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AiError";
    this.status = status; // 503 not set up, 502 the model failed, 500 bad output
  }
}

// Is the feature switched on? (Is there an API key?) Routes use this to answer
// with a clear message instead of a crash when the key is missing.
function isConfigured() {
  return Boolean(apiKey());
}

// Turns our content blocks (plain objects used by the routes) into the "parts"
// Gemini expects. A text block becomes { text }, and a PDF document block
// becomes inline data Gemini reads directly.
function toGeminiParts(content) {
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
  return blocks.map((block) => {
    if (block.type === "document" && block.source && block.source.type === "base64") {
      return { inlineData: { mimeType: block.source.media_type, data: block.source.data } };
    }
    return { text: block.text || "" };
  });
}

// The real network call. Kept as its own property so tests can replace it
// with a canned reply and never touch the network.
async function _create(params) {
  const client = new GoogleGenAI({ apiKey: apiKey() });
  return client.models.generateContent(params);
}

// Pulls a JSON object out of the model's reply. The model is asked to return
// only JSON, but this also copes with stray text or ```json fences around it.
function parseJson(text) {
  if (typeof text !== "string") throw new AiError(500, "The AI returned nothing usable.");

  // Drop a leading ```json / ``` fence and its closing fence, if present
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall back to the first {...} block in the text
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        /* falls through to the error below */
      }
    }
    throw new AiError(500, "The AI response was not valid JSON.");
  }
}

// Turns a Gemini SDK error into a clear AiError with the right status.
function mapError(error) {
  const status = error && error.status;
  const text = ((error && error.message) || "").toLowerCase();

  if (status === 401 || status === 403 || text.includes("api key") || text.includes("api_key") || text.includes("permission")) {
    return new AiError(502, "Google rejected the API key. Check GEMINI_API_KEY.");
  }
  // Only call it a model problem when the message really is about the model.
  if (status === 404 || text.includes("not found for api version") || text.includes("no model") || text.includes("unknown model")) {
    return new AiError(502, `Google can't use the model "${MODEL}". Set GEMINI_MODEL to one your key lists ` +
      "(a \"flash\" model is ideal).");
  }
  if (status === 429 || text.includes("quota") || text.includes("resource_exhausted") || text.includes("rate limit")) {
    return new AiError(502, "Gemini's free limit was hit for now. Please wait a minute and try again.");
  }
  return new AiError(502, "Could not reach Gemini. Please try again.");
}

// True when the error looks like "this model doesn't support that config
// option" (e.g. JSON response mode) rather than a real failure — so we can
// retry the request in a plainer form.
function isUnsupportedOption(error) {
  const text = ((error && error.message) || "").toLowerCase();
  return text.includes("not supported") || text.includes("json") ||
    text.includes("response_mime_type") || text.includes("responsemimetype") ||
    text.includes("response schema") || text.includes("invalid") || error.status === 400;
}

// Sends one request to Gemini and returns the parsed JSON object.
//   system  : the instructions string
//   content : a string, or an array of content blocks (text and/or a PDF document)
// Throws an AiError the route can turn into a clean HTTP response.
async function complete({ system, content, maxTokens = 2048 }) {
  if (!isConfigured()) {
    throw new AiError(503, "AI features are off: no GEMINI_API_KEY is set on the server.");
  }

  const contents = [{ role: "user", parts: toGeminiParts(content) }];
  const baseConfig = { systemInstruction: system, maxOutputTokens: maxTokens, temperature: 0.2 };

  // Try the config variants from the first one known to work this run. If a
  // variant is rejected because the model doesn't support one of its options,
  // step down to a plainer one and remember where we landed.
  let response;
  let lastError;
  for (let i = variantIndex; i < CONFIG_VARIANTS.length; i++) {
    try {
      response = await module.exports._create({
        model: MODEL,
        contents,
        config: CONFIG_VARIANTS[i](baseConfig),
      });
      variantIndex = i;                   // this variant works; start here next time
      break;
    } catch (error) {
      if (isUnsupportedOption(error)) {
        lastError = error;
        continue;                         // option not supported — try a plainer variant
      }
      throw mapError(error);
    }
  }
  if (!response) throw mapError(lastError);

  // The SDK's convenience getter joins the text parts of the reply.
  const text = typeof response.text === "string" ? response.text : "";
  if (!text) {
    throw new AiError(502, "The AI returned an empty response (it may have been blocked). Please try again.");
  }

  return parseJson(text);
}

// Turns a stored resume (a Mongo buffer) into a content block the model can read.
//   PDF  -> a document block Gemini reads directly (no text extraction needed)
//   Word -> text pulled out with mammoth
//   else -> null, and the caller falls back to the typed profile
// Returns { block, note } where note explains any limitation, or null.
async function resumeToContent(resume) {
  if (!resume || !resume.data || !resume.data.length) return null;

  const type = resume.content_type || "";
  const buffer = Buffer.isBuffer(resume.data) ? resume.data : Buffer.from(resume.data.buffer || resume.data);

  if (type === "application/pdf") {
    return {
      block: {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: buffer.toString("base64") },
      },
      note: null,
    };
  }

  // Word .docx (and .doc, best effort) -> plain text
  if (/word|officedocument/.test(type)) {
    try {
      const mammoth = require("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      const text = (result && result.value ? result.value : "").trim();
      if (text) {
        return { block: { type: "text", text: "Resume (from the uploaded Word file):\n" + text }, note: null };
      }
    } catch {
      /* fall through to the note below */
    }
    return { block: null, note: "The uploaded Word resume could not be read, so the profile was used instead." };
  }

  return { block: null, note: "The uploaded resume format could not be read, so the profile was used instead." };
}

module.exports = {
  MODEL,
  AiError,
  isConfigured,
  parseJson,
  complete,
  resumeToContent,
  _create, // replaced in tests
};