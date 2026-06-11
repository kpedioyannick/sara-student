// Regroupe une liste plate d'annales (1 ligne par exo × compétence) en sessions
// (un sujet d'examen complet). Dédoublonne par numéro d'exo, trie par exo croissant.
// Partagé entre ChapterSheet (sélection de session) et App (reconstruction de la
// session paginée depuis un lien direct ?activity=<id>).
export function groupAnnaleSessions(annales) {
  const bySession = new Map();
  for (const a of annales || []) {
    const key = a.session || a.sessionLabel || a.label || `s${a.activityId}`;
    if (!bySession.has(key)) {
      bySession.set(key, { session: key, sessionLabel: a.sessionLabel || a.label || '', items: new Map() });
    }
    const grp = bySession.get(key);
    // Clé de dédoublonnage : le numéro d'exo (sinon l'activityId).
    const exoKey = a.exo != null ? `exo${a.exo}` : `act${a.activityId}`;
    if (!grp.items.has(exoKey)) {
      grp.items.set(exoKey, { activityId: a.activityId, exo: a.exo ?? null, theme: a.theme || null });
    }
  }
  return Array.from(bySession.values()).map((g) => ({
    session: g.session,
    sessionLabel: g.sessionLabel,
    items: Array.from(g.items.values()).sort((x, y) => (x.exo ?? 999) - (y.exo ?? 999)),
  }));
}
