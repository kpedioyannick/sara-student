// Rendu markdown + KaTeX partagé.
// Le LLM émet du LaTeX inline `$…$` et display `$$…$$` dans le markdown. Plutôt
// que d'extraire les formules à la regex puis de les réinsérer (fragile : ne
// gérait pas `$…$`, mélangeait les délimiteurs), on branche l'extension marked
// officielle `marked-katex-extension` : elle tokenise le math PENDANT le parse,
// donc marked ne touche jamais l'intérieur des formules (pas de `_`/`*`/`\`
// mal interprétés). `nonStandard:true` autorise `$` collé à un chiffre
// (ex. `$5\times 10^3$`). Sanitisation finale (contenu LLM non fiable).
import { marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import DOMPurify from 'dompurify';

marked.use(markedKatex({ throwOnError: false, nonStandard: true, output: 'html' }));

// Markdown bloc (avec <p>, listes, titres…).
export function renderMarkdown(md) {
  if (!md) return '';
  try {
    return DOMPurify.sanitize(marked.parse(String(md), { breaks: true, gfm: true }));
  } catch (_) {
    return String(md).replace(/[<>]/g, '');
  }
}

// Variante inline (pas de bloc <p>) pour les champs courts.
export function renderInlineMarkdown(md) {
  if (!md) return '';
  try {
    return DOMPurify.sanitize(marked.parseInline(String(md), { breaks: true, gfm: true }));
  } catch (_) {
    return String(md).replace(/[<>]/g, '');
  }
}
