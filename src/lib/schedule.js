// Wrappers fetch pour /api/user/schedule* (auth requise via Bearer JWT).
// Endpoint amont : AnythingLLM (server/endpoints/workspaceThreads.js:301-369).
// Shape d'un slot — cf. saralearn-anythingllm server/utils/users/schedule.js :
//   { id, type:"school"|"revision",
//     dayOfWeek:"mon"|...|"sun", start:"HH:MM", end:"HH:MM",
//     recurrence:"weekly"|"daily"|"once", date?:"YYYY-MM-DD",
//     title, subject, note, teacher, room,
//     workspaceSlug, threadSlug, threadLabel, color, createdAt }

import { getToken, handleAuth401 } from './api';

function authHeaders() {
  const t = getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function request(method, path, body) {
  const r = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    handleAuth401(r);
    const txt = await r.text().catch(() => '');
    throw new Error(`${method} ${path} → ${r.status}: ${txt.slice(0, 160)}`);
  }
  return r.json();
}

export function getSchedule() {
  return request('GET', '/user/schedule'); // → { slots: [...] }
}

export function createSlot(slot) {
  return request('POST', '/user/schedule/slots', slot); // → { success, slot }
}

export function updateSlot(id, patch) {
  return request('PATCH', `/user/schedule/slots/${encodeURIComponent(id)}`, patch);
}

export function deleteSlot(id) {
  return request('DELETE', `/user/schedule/slots/${encodeURIComponent(id)}`); // → { success }
}
