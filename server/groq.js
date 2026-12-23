// The daily council's chair thinks with a free Groq model (OpenAI-style API).
// Only public match facts are sent: teams, prices, votes, scout warnings.
// No key (GROQ_API_KEY), out of free requests, or any error: returns null and the
// chair falls back to its fixed rules.
import { config } from './config.js';
import { log } from './log.js';

const URL = 'https://api.groq.com/openai/v1/chat/completions';
// The free plan limits requests and tokens per minute and per day. The council needs about
// 10-20 requests a day; calls are spaced out and a 'too many requests' answer is retried once.
export const GROQ = { perDay: 80, timeout: 60000, gap: 20000, maxWait: 65000 };
let lastCall = 0;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export const groqReady = () => Boolean(config.groqKey);

/** One question, a JSON object back (or null). `usage` = state.daily.ai, counts the day's requests. */
export async function askJson(system, user, { usage, maxTokens = 1400 } = {}) {
  if (!config.groqKey) return null;
  const day = new Date().toISOString().slice(0, 10);
  if (usage) {
    if (usage.day !== day) Object.assign(usage, { day, calls: 0, tokens: 0, texts: 0, dropped: 0, names: 0 });
    if (usage.calls >= GROQ.perDay) return null;
    usage.calls++;
  }
  const send = async () => {
    const wait = lastCall + GROQ.gap - Date.now();
    if (wait > 0) await pause(wait);
    lastCall = Date.now();
    return fetch(URL, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + config.groqKey, 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.groqModel, temperature: 0.5, max_completion_tokens: maxTokens, reasoning_effort: 'low',
        response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      signal: AbortSignal.timeout(GROQ.timeout),
    });
  };
  try {
    let response = await send();
    if (response.status === 429) {
      // Too many requests or tokens this minute: wait as long as Groq asks (at most about a minute), then once more.
      const after = Number(response.headers.get('retry-after'));
      await pause(Math.min(GROQ.maxWait, Number.isFinite(after) && after > 0 ? after * 1000 + 1000 : GROQ.maxWait));
      response = await send();
    }
    if (!response.ok) {
      const text = (await response.text()).slice(0, 300).replace(/\s+/g, ' ');
      if (usage) usage.lastError = response.status + ' ' + text;
      log.warn('Groq ' + response.status + ': ' + text);
      return null;
    }
    const data = await response.json();
    if (usage) usage.tokens = (usage.tokens || 0) + (data.usage?.total_tokens || 0);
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
