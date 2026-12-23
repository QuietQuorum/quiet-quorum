// Collects the chat answers the engine leaves on the message servers. It leaves each one on every server, but one of
// them may refuse it: "nothing new" on the first server does not mean there is no answer, so the next one is asked too.

const AFTER = 90000;   // more lines of the same answer can follow the first ones
const SPARE = 30000;   // the other servers refuse questions that come too close together

/**
 * `read(server, since)` gives ntfy's lines (it throws when the server refuses), `open(text)` decrypts one message.
 * `look()` returns all answers so far; `due(waiting)` says whether it is worth asking now.
 */
export function answerBox({ servers, read, open, every = 8000, keep = 60 }) {
  let answers = [], asked = 0, found = -Infinity, spare = -Infinity;
  const since = {};
  return {
    all: () => answers,
    due: (waiting, now = Date.now()) => !asked || ((waiting || now - found < AFTER) && now - asked >= every),
    async look(now = Date.now()) {
      asked = now;
      let refused = false;
      for (const server of servers) {
        if (server !== servers[0]) { if (!refused && now - spare < SPARE) break; spare = now; }
        let lines; try { lines = await read(server, since[server] || '3h'); refused = false; } catch { refused = true; continue; }
        const known = new Set(answers.map(idOf)), fresh = [];
        for (const line of lines) {
          try { const event = JSON.parse(line); if (event.event !== 'message') continue; fresh.push(await open(event.message)); since[server] = Math.max(since[server] || 0, event.time); } catch { /* not ours */ }
        }
        const news = fresh.filter(a => !known.has(idOf(a)));
        if (!news.length) continue;
        answers = [...new Map([...answers, ...news].map(a => [idOf(a), a])).values()].slice(-keep); found = now;
        break;
      }
      return answers;
    },
  };
}
const idOf = answer => (answer.messages || []).map(m => m.id).join();
