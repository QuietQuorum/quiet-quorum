/**
 * Where the online page leaves its encrypted messages for the engine (copied tickets, game picks, chat).
 * Since December 2026 ntfy.sh refuses every post that comes from a web page, so the page writes to the
 * first server that takes it; the engine reads all of them. The messages are encrypted with the dashboard
 * key, so a server only ever sees ciphertext under a topic name derived from that key.
 */
export const INBOX_SERVERS = ['https://ntfy.envs.net', 'https://ntfy.sh'];
