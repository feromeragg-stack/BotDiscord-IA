// src/openai.js
import OpenAI from "openai";

const OPENAI_KEY = (process.env.OPENAI_API_KEY || "").trim();
const FORCE_OLLAMA =
  String(process.env.FORCE_OLLAMA || "false").toLowerCase() === "true";
const hasOpenAI = OPENAI_KEY.length > 0 && !FORCE_OLLAMA;

let openai = null;
if (hasOpenAI) openai = new OpenAI({ apiKey: OPENAI_KEY });

// Ollama (local)
const OLLAMA_BASE_URL = (
  process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434"
).trim();
const OLLAMA_MODEL = (process.env.OLLAMA_MODEL || "phi3:mini").trim();

const FALLBACKS = [
  "¡Qué buena pregunta! Contame un poco más…",
  "Estoy 100% listo. ¿Qué querés lograr hoy?",
];

// Helper timeout para fetch
function fetchWithTimeout(url, options = {}, ms = 20000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), ms);
  return fetch(url, { ...options, signal: controller.signal }).finally(() =>
    clearTimeout(id)
  );
}

// --- prompts
function buildSystemPrompt({ aboutFernando = false, profile }) {
  const common = [
    "Sos un asistente breve, claro y útil.",
    "No inventes datos. Responde en español neutro.",
    "Si te piden pasos/recetas/listas, respóndelas directamente.",
  ];

  if (!aboutFernando) {
    // ⚠️ regla clave: NO hablar de Fernando salvo que te lo pidan
    common.push(
      "No hagas referencia a Fernando Romera ni a su vida personal a menos que el usuario lo pida explícitamente.",
      "Si la pregunta no menciona a Fernando ni su contexto, responde de forma general sin personalizar."
    );
    return common.join(" ");
  }

  // Si la pregunta SÍ es sobre Fernando, agregamos su contexto
  return (
    common.join(" ") +
    ` Contexto sobre Fernando: nombre=${profile.name}; cumpleaños=${profile.birthday}; bio="${profile.bio}".`
  );
}

async function callOpenAI(message, profile, { aboutFernando }) {
  const system = buildSystemPrompt({ aboutFernando, profile });
  const res = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: system },
      { role: "user", content: message },
    ],
    temperature: 0.7,
    max_tokens: 300,
  });
  return res.choices?.[0]?.message?.content?.trim();
}

async function callOllama(message, profile, { aboutFernando }) {
  const system = buildSystemPrompt({ aboutFernando, profile });
  const prompt = `${system}\n\nUsuario: ${message}\nAsistente:`;
  const res = await fetchWithTimeout(
    `${OLLAMA_BASE_URL}/api/generate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
        options: { temperature: 0.7 },
      }),
    },
    25000
  );
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  const json = await res.json();
  return (json?.response || "").trim();
}

export function getAIBackendName() {
  return hasOpenAI ? "OpenAI (gpt-4o-mini)" : `Ollama (${OLLAMA_MODEL})`;
}

// API pública
export async function chatWithAI(message, profile, opts = {}) {
  const aboutFernando = !!opts.aboutFernando; // ← flag clave
  console.log(
    "[IA] backend:",
    getAIBackendName(),
    "| aboutFernando:",
    aboutFernando
  );

  if (hasOpenAI) {
    try {
      const txt = await callOpenAI(message, profile, { aboutFernando });
      if (txt) return txt;
    } catch (e) {
      console.error("[OpenAI ERROR]", e);
    }
  }

  try {
    const txt = await callOllama(message, profile, { aboutFernando });
    if (txt) return txt;
  } catch (e) {
    console.error("[Ollama ERROR]", e);
  }

  return FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)];
}
