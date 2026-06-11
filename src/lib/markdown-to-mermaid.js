// Convertit un markdown markmap (titres `#`/`##`/`###`/listes `-`) en source
// mindmap Mermaid. Si la source ressemble déjà à du Mermaid (commence par
// `mindmap`), elle est retournée telle quelle (passe-plat).

// LaTeX : mermaid ne rend pas les maths → on aplatit (délimiteurs $…$ / \(…\) /
// \[…\] + commandes \frac, \times… retirés). La source mindmap garde le LaTeX
// brut (rendu KaTeX côté vidéo portrait) ; mermaid doit juste ne pas le montrer.
const stripLatex = (s) =>
  String(s)
    .replace(/\$\$?|\\[()[\]]/g, " ")
    .replace(/\\[a-zA-Z]+\s*/g, " ");

// Texte pour le label de la racine : strip markdown léger, garde unicode.
const cleanRoot = (s) =>
  stripLatex(s)
    .replace(/[`*_~^]/g, "")
    .replace(/[()[\]{}"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Pour les autres labels on enveloppe en ["..."] (forme "raw text" de mermaid
// mindmap) — supporte unicode, ponctuation, `:`, etc. sans casser le parser.
const quotedLabel = (s) => {
  const cleaned = stripLatex(s)
    .replace(/[`*_~^]/g, "")
    .replace(/[(){}[\]]/g, " ")
    .replace(/"/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return `["${cleaned}"]`;
};

export function markdownToMermaidMindmap(source, fallbackRoot = "Mindmap") {
  const raw = String(source || "").trim();
  if (!raw) return `mindmap\n  root(("${fallbackRoot}"))`;
  if (/^mindmap\b/i.test(raw)) return raw;

  const lines = raw.split(/\r?\n/);
  const out = ["mindmap"];
  let rootEmitted = false;
  // P18.a — Le LLM produit parfois un 2e bloc ```markmap (syntaxe asterisks)
  // à la suite de la carte # / ## / ###. On skip ce bloc pour éviter la
  // pollution (lignes `* ...` qui tomberaient en niveau 2 par fallback).
  let inFencedBlock = false;

  const ensureRoot = () => {
    if (!rootEmitted) {
      out.push(`  root(("${fallbackRoot}"))`);
      rootEmitted = true;
    }
  };

  for (const lineRaw of lines) {
    const line = lineRaw.replace(/\s+$/g, "");
    if (!line.trim()) continue;
    if (/^description\s*:/i.test(line)) continue;
    // Détection ouverture/fermeture d'un bloc ```markmap (ou ```markdown)
    // n'importe où dans la source. Tout ce qui est à l'intérieur est skip.
    if (/^```/i.test(line)) {
      inFencedBlock = !inFencedBlock;
      continue;
    }
    if (inFencedBlock) continue;

    const h1 = line.match(/^# +(.*)$/);
    if (h1) {
      // Premier `#` = racine. Les suivants sont rétrogradés en branches `##`
      // pour éviter "There can be only one root" sur les sorties LLM bavardes.
      if (!rootEmitted) {
        out.push(`  root(("${cleanRoot(h1[1]) || fallbackRoot}"))`);
        rootEmitted = true;
      } else {
        out.push(`    ${quotedLabel(h1[1])}`);
      }
      continue;
    }
    const h2 = line.match(/^## +(.*)$/);
    if (h2) { ensureRoot(); out.push(`    ${quotedLabel(h2[1])}`); continue; }
    const h3 = line.match(/^### +(.*)$/);
    if (h3) { ensureRoot(); out.push(`      ${quotedLabel(h3[1])}`); continue; }
    const h4 = line.match(/^#### +(.*)$/);
    if (h4) { ensureRoot(); out.push(`        ${quotedLabel(h4[1])}`); continue; }

    const bullet = line.match(/^(\s*)- +(.*)$/);
    if (bullet) {
      ensureRoot();
      const indent = Math.floor(bullet[1].length / 2);
      const pad = "    ".repeat(Math.max(2, 2 + indent));
      out.push(`${pad}${quotedLabel(bullet[2])}`);
      continue;
    }
    ensureRoot();
    out.push(`    ${quotedLabel(line)}`);
  }
  ensureRoot();
  return out.join("\n");
}
