// Tarifs OpenAI (Standard, contexte court), en dollars par million de tokens.
// Source : https://developers.openai.com/api/docs/pricing (relevé du 2026-11-05).
// OpenAI n'expose pas les prix via l'API : à mettre à jour à la main si les tarifs changent.
// [entrée, entrée en cache (null = pas de remise), sortie]
const PRICES = {
  'gpt-6-astra': [10, 1, 50],
  'gpt-6.1-sol': [2, 0.1, 10],
  'gpt-6.1-terra': [1, 0.05, 5],
  'gpt-6-sol': [2, 0.2, 10],
  'gpt-6-luna': [0.1, 0.01, 0.5],
  'gpt-5.6-sol': [4, 0.4, 20],
  'gpt-5.6-terra': [2, 0.2, 12],
  'gpt-5.6-luna': [0.2, 0.02, 1.2],
  'gpt-5.5': [5, 0.5, 30],
  'gpt-5.5-pro': [30, null, 180],
  'gpt-5.4': [2.5, 0.25, 15],
  'gpt-5.4-pro': [30, null, 180],
  'gpt-5.4-mini': [0.75, 0.075, 4.5],
  'gpt-5.4-nano': [0.2, 0.02, 1.25],
  'gpt-5.2': [1.75, 0.175, 14],
  'gpt-5.2-pro': [21, null, 168],
  'gpt-5.1': [1.25, 0.125, 10],
  'gpt-5': [1.25, 0.125, 10],
  'gpt-5-mini': [0.25, 0.025, 2],
  'gpt-5-nano': [0.05, 0.005, 0.4],
  'gpt-5-pro': [15, null, 120],
  'gpt-4.1': [2, 0.5, 8],
  'gpt-4.1-mini': [0.4, 0.1, 1.6],
  'gpt-4.1-nano': [0.1, 0.025, 0.4],
  'gpt-4o': [2.5, 1.25, 10],
  'gpt-4o-mini': [0.15, 0.075, 0.6],
  'o3-pro': [20, null, 80],
  'o3': [2, 0.5, 8],
  'o4-mini': [1.1, 0.275, 4.4],
  'o3-mini': [1.1, 0.55, 4.4],
  'o1': [15, 7.5, 60],
  'o1-pro': [150, null, 600],
  'chat-latest': [5, 0.5, 30],
  'chatgpt-4o-latest': [5, null, 15],
  'gpt-4-turbo': [10, null, 30],
  'gpt-4': [30, null, 60],
  'gpt-3.5-turbo': [0.5, null, 1.5],
};

// Trouve le tarif d'un id : exact, sans suffixe de date, puis plus long préfixe "famille-".
function priceFor(model) {
  if (!model) return null;
  const id = String(model).toLowerCase();
  const toObj = (p) => (p ? { input: p[0], cached: p[1] ?? p[0], output: p[2] } : null);
  if (PRICES[id]) return toObj(PRICES[id]);
  const undated = id.replace(/-\d{4}-\d{2}-\d{2}$/, '');
  if (PRICES[undated]) return toObj(PRICES[undated]);
  let best = null;
  for (const key of Object.keys(PRICES)) {
    if (undated.startsWith(key + '-') && (!best || key.length > best.length)) best = key;
  }
  return best ? toObj(PRICES[best]) : null;
}

// usage = objet `usage` de l'API Responses.
function costOf(model, usage) {
  const p = priceFor(model);
  if (!p || !usage) return null;
  const input = usage.input_tokens || 0;
  const cached = Math.min(usage.input_tokens_details?.cached_tokens || 0, input);
  const output = usage.output_tokens || 0;
  return ((input - cached) * p.input + cached * p.cached + output * p.output) / 1e6;
}

module.exports = { priceFor, costOf };
