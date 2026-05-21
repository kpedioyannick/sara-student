// Plages de disponibilité de l'élève (`userSettings.availability`).
// Backend : GET / PUT `/api/user/schedule/availability` (cf. schedule.js
// dans saralearn-anythingllm/server/utils/users/schedule.js).
//
// Sert de contrainte à la planification automatique côté front
// (chaîne SRS, bouton cœur, "Planifier un temps de travail").

import { getToken, handleAuth401 } from './api';

export const DEFAULT_AVAILABILITY = {
  weekly: {
    mon: [{ start: '17:00', end: '21:00' }],
    tue: [{ start: '17:00', end: '21:00' }],
    wed: [{ start: '17:00', end: '21:00' }],
    thu: [{ start: '17:00', end: '21:00' }],
    fri: [{ start: '17:00', end: '21:00' }],
    sat: [{ start: '14:00', end: '20:00' }],
    sun: [{ start: '15:00', end: '21:00' }],
  },
};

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

// Retourne la config availability de l'utilisateur ou DEFAULT_AVAILABILITY.
// Le backend renvoie déjà les défauts si non configuré → on dégrade quand même
// en local si erreur réseau.
export async function getAvailability() {
  try {
    const d = await request('GET', '/user/schedule/availability');
    return d?.availability || DEFAULT_AVAILABILITY;
  } catch (_) {
    return DEFAULT_AVAILABILITY;
  }
}

// Persiste la config availability. Payload : { weekly: { [day]: [{start,end}] } }
export async function setAvailability(availability) {
  return request('PUT', '/user/schedule/availability', availability);
}
