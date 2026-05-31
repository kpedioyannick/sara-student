// Rendu markdown + KaTeX partagé (extrait de FicheView).
// Le LLM émet du markdown contenant du LaTeX `\(…\)` (inline) et `$$…$$` /
// `\[…\]` (display). On EXTRAIT les formules AVANT `marked` (sinon il interprète
// les `_`, `*`, `\` des formules), on les rend via KaTeX, puis on réinsère le
// HTML aux placeholders APRÈS le markdown. Sanitisation finale (LLM non fiable).
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import katex from 'katex';

function renderKatex(tex, displayMode) {
  try {
    return katex.renderToString(tex.trim(), { displayMode, throwOnError: false, output: 'html' });
  } catch (_) {
    return displayMode ? `$$${tex}$$` : `\\(${tex}\\)`;
  }
}

function withMath(md, renderInner) {
  const store = [];
  const stash = (html) => { const tok = `@@KMATH${store.length}@@`; store.push(html); return tok; };
  const protectedMd = String(md)
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => stash(renderKatex(t, true)))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => stash(renderKatex(t, true)))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => stash(renderKatex(t, false)));
  const html = renderInner(protectedMd)
    .replace(/@@KMATH(\d+)@@/g, (_, i) => store[Number(i)] ?? '');
  return DOMPurify.sanitize(html);
}

// Markdown bloc (avec <p>, listes, titres…).
export function renderMarkdown(md) {
  if (!md) return '';
  try {
    return withMath(md, (s) => marked.parse(s, { breaks: true, gfm: true }));
  } catch (_) {
    return String(md).replace(/[<>]/g, '');
  }
}

// Variante inline (pas de bloc <p>) pour les champs courts.
export function renderInlineMarkdown(md) {
  if (!md) return '';
  try {
    return withMath(md, (s) => marked.parseInline(s, { breaks: true, gfm: true }));
  } catch (_) {
    return String(md).replace(/[<>]/g, '');
  }
}
