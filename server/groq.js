// The daily council's chair thinks with a free Groq model (OpenAI-style API).
// Only public match facts are sent: teams, prices, votes, scout warnings.
// No key (GROQ_API_KEY), out of free requests, or any error: returns null and the
// chair falls back to its fixed rules.
import { config } from './config.js';
import { log } from './log.js';

const URL = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ = { perDay: 80, timeout: 60000 };

export const groqReady = () => Boolean(config.groqKey);

/** One question, a JSON object back (or null). `usage` = state.daily.ai, counts the day's requests. */
export async function askJson(system, user, { usage, maxTokens = 1400 } = {}) {
  if (!config.groqKey) return null;
  const day = new Date().toISOString().slice(0, 10);
  if (usage) {
    if (usage.day !== day) { usage.day = day; usage.calls = 0; }
    if (usage.calls >= GROQ.perDay) return null;
    usage.calls++;
  }
  try {
    const response = await fetch(URL, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + config.groqKey, 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.groqModel, temperature: 0.5, max_completion_tokens: maxTokens, reasoning_effort: 'medium',
        response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      signal: AbortSignal.timeout(GROQ.timeout),
    });
    if (!response.ok) {
      const text = (await response.text()).slice(0, 300).replace(/\s+/g, ' ');
      if (usage) usage.lastError = response.status + ' ' + text;
      log.warn('Groq ' + response.status + ': ' + text);
      return null;
    }
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    const json = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1));
    if (usage) usage.lastError = null;
    return json;
  } catch (error) {
    if (usage) usage.lastError = error.message;
    log.warn('Groq failed: ' + error.message);
    return null;
  }
}
