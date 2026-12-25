/**
 * `bot/trello/client.py`ning Node ekvivalenti — faqat xodim qo'shish formasi
 * uchun kerak bo'lgan bitta chaqiruv (username -> member id). Global `fetch`
 * (Node 18+) yetarli, yangi paket kerak emas.
 */
const TRELLO_BASE = 'https://api.trello.com/1';
const TIMEOUT_MS = 15e3; // Trello javob bermasa forma osilib qolmasin

class TrelloLookupError extends Error {
  constructor(status, body) {
    super(`Trello API xatosi (status=${status})`);
    this.status = status;
    this.body = body;
  }
}

async function getMemberId(username) {
  const url = `${TRELLO_BASE}/members/${encodeURIComponent(username)}?key=${process.env.TRELLO_API_KEY}&token=${process.env.TRELLO_TOKEN}&fields=id`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    throw new TrelloLookupError(res.status, await res.text().catch(() => ''));
  }
  const data = await res.json();
  return data.id;
}

async function get(path, params = '') {
  const res = await fetch(`${TRELLO_BASE}${path}?key=${process.env.TRELLO_API_KEY}&token=${process.env.TRELLO_TOKEN}${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new TrelloLookupError(res.status, await res.text().catch(() => ''));
  return res.json();
}

// ponytail: 5 daqiqalik keshda — doska a'zolari kamdan-kam o'zgaradi, forma har ochilganda Trello'ga bormasin.
let membersCache = { at: 0, listId: null, members: null };
/** Ro'yxat joylashgan doskaning a'zolari (botning `_resolve_board_id` bilan bir xil yo'l). */
async function boardMembers(listId) {
  if (membersCache.listId === listId && Date.now() - membersCache.at < 5 * 60e3) return membersCache.members;
  const { idBoard } = await get(`/lists/${listId}`, '&fields=idBoard');
  const members = await get(`/boards/${idBoard}/members`, '&fields=fullName,username');
  membersCache = { at: Date.now(), listId, members };
  return members;
}

module.exports = { getMemberId, boardMembers, TrelloLookupError };
