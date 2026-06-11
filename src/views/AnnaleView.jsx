import React, { useEffect, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import { correctAnnale } from '../lib/api';
import { renderMarkdown } from '../lib/markdown';

// ── Helpers crop/rotation (canvas) ───────────────────────────────────────────
// Recadre + pivote une image source selon la zone (pixels) de react-easy-crop.
// Retourne un Blob JPEG prêt à envoyer à l'OCR.
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener('load', () => resolve(img));
    img.addEventListener('error', reject);
    img.src = url;
  });
}
function rotatedBBox(w, h, deg) {
  const r = (deg * Math.PI) / 180;
  return {
    width: Math.abs(Math.cos(r) * w) + Math.abs(Math.sin(r) * h),
    height: Math.abs(Math.sin(r) * w) + Math.abs(Math.cos(r) * h),
  };
}
async function cropToBlob(imageSrc, pixelCrop, rotation = 0) {
  const image = await loadImage(imageSrc);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const { width: bw, height: bh } = rotatedBBox(image.width, image.height, rotation);
  canvas.width = bw;
  canvas.height = bh;
  ctx.translate(bw / 2, bh / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.translate(-image.width / 2, -image.height / 2);
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height);
  canvas.width = pixelCrop.width;
  canvas.height = pixelCrop.height;
  ctx.putImageData(data, 0, 0);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92));
}

// Rendu NATIF d'un exercice d'annale Brevet, en 2 étapes (choix Yannick) :
//   ÉTAPE 1 « lecture »  : le PDF du sujet remplit l'écran (~90%), bouton « J'ai fini » en bas.
//   ÉTAPE 2 « réponse »  : bandeau PDF cliquable (revoir le sujet) + zone réponse + Corriger.
// Après correction : feedback/score, puis « Voir le corrigé » ouvre le PDF corrigé en grand.
// Le score remonte via onResult (→ user_exercises). Calqué sur OpenExerciseView pour l'OCR.

function AnnaleView({ annale, activityId, accent = '#C2410C', onResult }) {
  const { label, theme, exo, page, subjectPdf, correctionPdf } = annale || {};
  // Provenance « Asie 2024 » = partie avant le tiret cadratin du label complet.
  const sessionLabel = (label || '').split('—')[0].trim();

  const [step, setStep] = useState('read');          // 'read' | 'answer'
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);        // { isCorrect, score, feedback }
  const [viewCorrection, setViewCorrection] = useState(false); // grand PDF corrigé
  const reportedRef = useRef(false);

  // Photo → OCR (réutilise le micro-service PaddleOCR existant).
  const cameraRef = useRef(null);
  const fileRef = useRef(null);
  const [photos, setPhotos] = useState([]);          // aperçus des pages validées (URLs objet)
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState(null);

  // File d'attente d'édition : chaque image sélectionnée passe par la modale
  // (crop + rotation + zoom) avant l'OCR. editIdx = -1 → éditeur fermé.
  const [editQueue, setEditQueue] = useState([]);    // [{ url }]
  const [editIdx, setEditIdx] = useState(-1);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const croppedPixelsRef = useRef(null);

  function resetUploads() {
    setPhotos((prev) => { prev.forEach((u) => URL.revokeObjectURL(u)); return []; });
    setEditQueue((prev) => { prev.forEach((it) => URL.revokeObjectURL(it.url)); return []; });
    setEditIdx(-1); croppedPixelsRef.current = null; setOcrError(null);
  }

  useEffect(() => {
    setStep('read'); setAnswer(''); setBusy(false); setError(null);
    setResult(null); setViewCorrection(false); reportedRef.current = false;
    resetUploads();
  }, [activityId]);

  // Révoque les aperçus + la file au démontage (refs pour toujours avoir la dernière valeur).
  const photosRef = useRef([]);
  const queueRef = useRef([]);
  useEffect(() => { photosRef.current = photos; }, [photos]);
  useEffect(() => { queueRef.current = editQueue; }, [editQueue]);
  useEffect(() => () => {
    photosRef.current.forEach((u) => URL.revokeObjectURL(u));
    queueRef.current.forEach((it) => URL.revokeObjectURL(it.url));
  }, []);

  // Sélection (multiple) → ouvre l'éditeur sur la 1re image (les autres suivent).
  function onPhotoSelected(ev) {
    const files = Array.from(ev.target.files || []);
    ev.target.value = ''; // autorise re-sélection des mêmes fichiers
    if (!files.length) return;
    const items = files.map((f) => ({ url: URL.createObjectURL(f) }));
    setEditQueue(items);
    setEditIdx(0);
    setCrop({ x: 0, y: 0 }); setZoom(1); setRotation(0);
    croppedPixelsRef.current = null; setOcrError(null);
  }

  async function ocrBlob(blob) {
    const form = new FormData();
    form.append('image', blob, 'page.jpg');
    const r = await fetch('/api/ocr/manuscrit', { method: 'POST', body: form });
    if (!r.ok) throw new Error(`OCR ${r.status}`);
    const data = await r.json();
    const text = String(data.text || '').trim();
    if (text) setAnswer((prev) => (prev ? prev.trimEnd() + '\n\n' : '') + text);
  }

  // Passe à la page suivante de la file (ou ferme l'éditeur si terminé).
  function advanceEdit() {
    const next = editIdx + 1;
    if (next < editQueue.length) {
      setEditIdx(next);
      setCrop({ x: 0, y: 0 }); setZoom(1); setRotation(0);
      croppedPixelsRef.current = null;
    } else {
      setEditQueue([]); setEditIdx(-1); croppedPixelsRef.current = null;
    }
  }

  // « Valider la page » : applique crop+rotation → OCR → garde l'aperçu → page suivante.
  async function validateEdit() {
    const cur = editQueue[editIdx];
    if (!cur || ocrBusy) return;
    setOcrBusy(true); setOcrError(null);
    try {
      const blob = croppedPixelsRef.current
        ? await cropToBlob(cur.url, croppedPixelsRef.current, rotation)
        : await (await fetch(cur.url)).blob();
      await ocrBlob(blob);
      setPhotos((prev) => [...prev, cur.url]); // aperçu conservé (URL révoquée au reset/démontage)
      advanceEdit();
    } catch (e) {
      setOcrError(e.message || 'Lecture impossible');
    } finally {
      setOcrBusy(false);
    }
  }

  // « Annuler » : abandonne la page courante ET les suivantes (révoque leurs URLs).
  function cancelEdit() {
    for (let i = editIdx; i < editQueue.length; i++) {
      const u = editQueue[i]?.url; if (u) URL.revokeObjectURL(u);
    }
    setEditQueue([]); setEditIdx(-1); croppedPixelsRef.current = null;
  }

  async function correct() {
    if (busy || result) return;
    const ans = answer.trim();
    if (!ans) { setError('Écris ta réponse avant de corriger.'); return; }
    setBusy(true); setError(null);
    try {
      const r = await correctAnnale(activityId, ans);
      setResult(r);
      if (!reportedRef.current) {
        reportedRef.current = true;
        // correct = score /100 (décision Yannick), total = 100 → correct/total = score%.
        // isCorrect (réussi/pas) reste le critère de validation d'objectif.
        const score = Number.isFinite(r.score)
          ? Math.max(0, Math.min(100, Math.round(r.score)))
          : (r.isCorrect ? 100 : 0);
        onResult?.({
          correct: score,
          total: 100,
          isCorrect: !!r.isCorrect,
          rawData: { answer: ans, score, feedback: r.feedback },
        });
      }
    } catch (e) {
      setError(e.message || 'Correction impossible');
    } finally {
      setBusy(false);
    }
  }

  // height:100% → remplit le corps du tiroir ContentSheet (flex:1) ; la barre
  // d'action reste collée en bas, le PDF / la zone réponse scrollent à l'intérieur.
  const wrap = { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, maxWidth: '100%', overflowX: 'hidden' };
  const scrollBody = { flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' };
  const pdfBox = { flex: 1, minHeight: 0, border: '1px solid var(--line)', borderRadius: 'var(--r-md)', overflow: 'hidden', background: '#fff' };
  const bottomBar = { flex: 'none', paddingTop: 12, display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center' };
  const cta = (extra = {}) => ({
    display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 20px',
    borderRadius: 999, background: accent, color: '#fff', border: 'none',
    cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 700, fontSize: 14, ...extra,
  });
  const btn = (bg, fg) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
    borderRadius: 'var(--r-md)', background: bg, color: fg, border: '1px solid var(--line-strong)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13,
  });
  // Bouton "outline" : fond transparent, bordure + texte de la couleur donnée.
  const outline = (color) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
    borderRadius: 'var(--r-md)', background: 'transparent', color, border: `1px solid ${color}`,
    cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13,
  });

  // L'en-tête du tiroir porte déjà provenance + exo + thème : ici on ne garde que
  // l'action "revoir le sujet" (étape réponse). Sinon rien (évite le doublon).
  function TitleBar({ back }) {
    if (!back) return null;
    return (
      <div style={{ flex: 'none', display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <button type="button" style={{ ...btn('var(--surface)', 'var(--ink-900)'), padding: '6px 12px', fontSize: 12.5 }} onClick={back}>
          ↩︎ Revoir le sujet
        </button>
      </div>
    );
  }

  // ── Vue CORRIGÉ en grand (après correction) ──
  if (result && viewCorrection && correctionPdf) {
    return (
      <div style={wrap}>
        <TitleBar />
        <div style={pdfBox}>
          <PdfView src={correctionPdf} page={page} accent={accent} />
        </div>
        <div style={bottomBar}>
          <button type="button" style={cta({ background: 'var(--ink-900)' })} onClick={() => setViewCorrection(false)}>
            ↩︎ Revoir mon résultat
          </button>
        </div>
      </div>
    );
  }

  // ── Vue RÉSULTAT (feedback + accès corrigé) ──
  if (result) {
    return (
      <div style={wrap}>
        <TitleBar />
        <div style={scrollBody}>
          <div style={{
            padding: '16px 18px', borderRadius: 'var(--r-md)',
            background: result.isCorrect ? '#EAF7EE' : '#FBEAEA',
            border: `1px solid ${result.isCorrect ? '#BFE3C9' : '#E5B4B4'}`,
          }}>
            <p style={{ fontWeight: 700, margin: 0, fontSize: 17, color: result.isCorrect ? '#1F7A3D' : '#8A1F1F' }}>
              {result.isCorrect ? '✅ Bonne réponse' : '❌ À retravailler'}
              {Number.isFinite(result.score) && <span style={{ fontWeight: 600, opacity: 0.8 }}> · {result.score}/100</span>}
            </p>
            {result.feedback && (
              <div className="fiche-md t2q-open-md"
                style={{ fontSize: 15, lineHeight: 1.6, marginTop: 10, color: 'var(--ink-900)', overflowWrap: 'anywhere' }}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(result.feedback) }} />
            )}
          </div>
          <div style={{ marginTop: 14 }}>
            <p style={{ fontSize: 13, color: 'var(--ink-500)', margin: '0 0 6px' }}>Ta réponse :</p>
            <div style={{
              padding: '10px 12px', borderRadius: 'var(--r-md)', background: 'var(--surface)',
              border: '1px solid var(--line)', fontSize: 14, color: 'var(--ink-700)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
            }}>{answer}</div>
          </div>
        </div>
        <div style={bottomBar}>
          {correctionPdf && (
            <button type="button" style={cta()} onClick={() => setViewCorrection(true)}>👁 Voir le corrigé</button>
          )}
        </div>
      </div>
    );
  }

  // ── ÉTAPE 2 : RÉPONSE ──
  if (step === 'answer') {
    return (
      <div style={wrap}>
        <TitleBar back={() => setStep('read')} />
        <div style={scrollBody}>
          <label style={{ fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 15, color: 'var(--ink-900)' }}>
            Ta réponse à l'exercice {exo}
          </label>
          <textarea
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            rows={6}
            placeholder="Rédige ta réponse ici, ou prends ta copie en photo…"
            style={{
              width: '100%', boxSizing: 'border-box', maxWidth: '100%',
              marginTop: 8, padding: '12px 14px', borderRadius: 'var(--r-md)',
              border: '1px solid var(--line-strong)', fontFamily: 'var(--font-ui)', fontSize: 15,
              resize: 'vertical', minHeight: 150, background: '#fff',
            }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={onPhotoSelected} style={{ display: 'none' }} />
            <input ref={fileRef} type="file" accept="image/*" multiple onChange={onPhotoSelected} style={{ display: 'none' }} />
            <button type="button" style={outline('#0D9488')} onClick={() => cameraRef.current?.click()} disabled={ocrBusy}>📷 Photographier ma copie</button>
            <button type="button" style={outline('#7C3AED')} onClick={() => fileRef.current?.click()} disabled={ocrBusy}>📤 Ajouter des fichiers</button>
          </div>
          {ocrBusy && <p style={{ fontSize: 13, color: 'var(--ink-500)', marginTop: 8 }}>Lecture en cours…</p>}
          {photos.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {photos.map((u, i) => (
                <img key={i} src={u} alt={`Page ${i + 1}`}
                  style={{ height: 90, width: 'auto', borderRadius: 6, border: '1px solid var(--line)' }} />
              ))}
            </div>
          )}
          {ocrError && <p style={{ color: '#B00020', fontSize: 13, marginTop: 6 }}>Lecture impossible : {ocrError}</p>}
          {error && <p style={{ color: '#B00020', fontSize: 14, marginTop: 10 }}>❌ {error}</p>}
        </div>
        <div style={bottomBar}>
          <button type="button" onClick={correct} disabled={busy} style={cta({ background: '#2563EB', cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.7 : 1 })}>
            {busy ? 'Correction en cours…' : 'Corriger ma réponse'}
          </button>
        </div>

        {/* ── Modale d'édition (crop / rotation / zoom) avant OCR ── */}
        {editIdx >= 0 && editQueue[editIdx] && (
          <div style={{
            position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
            <div style={{
              display: 'flex', flexDirection: 'column', width: 'min(560px, 100%)',
              maxHeight: '92vh', background: '#fff', borderRadius: 'var(--r-md)', padding: 14,
            }}>
              <div style={{ position: 'relative', flex: 1, minHeight: 280, background: '#222', borderRadius: 8, overflow: 'hidden' }}>
                <Cropper
                  image={editQueue[editIdx].url}
                  crop={crop}
                  zoom={zoom}
                  rotation={rotation}
                  restrictPosition={false}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onRotationChange={setRotation}
                  onCropComplete={(_, areaPixels) => { croppedPixelsRef.current = areaPixels; }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button type="button" style={btn('var(--surface)', 'var(--ink-900)')} onClick={() => setRotation((r) => (r - 90 + 360) % 360)}>↺ Pivoter</button>
                <button type="button" style={btn('var(--surface)', 'var(--ink-900)')} onClick={() => setRotation((r) => (r + 90) % 360)}>↻ Pivoter</button>
                <label style={{ fontSize: 13, color: 'var(--ink-500)' }}>Zoom</label>
                <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} style={{ flex: 1, minWidth: 110 }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-500)' }}>Page {editIdx + 1} / {editQueue.length}</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" style={btn('var(--surface)', 'var(--ink-900)')} onClick={cancelEdit} disabled={ocrBusy}>Annuler</button>
                  <button type="button" style={cta({ background: '#2563EB', opacity: ocrBusy ? 0.7 : 1 })} onClick={validateEdit} disabled={ocrBusy}>
                    {ocrBusy ? 'Lecture…' : 'Valider la page'}
                  </button>
                </div>
              </div>
              {ocrError && <p style={{ color: '#B00020', fontSize: 13, marginTop: 6 }}>Lecture impossible : {ocrError}</p>}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── ÉTAPE 1 : LECTURE (PDF plein écran) ──
  // Pas de TitleBar ici : l'en-tête du tiroir + la barre de nav exos portent déjà
  // toute l'info. Le PDF du sujet occupe ainsi toute la hauteur disponible.
  return (
    <div style={wrap}>
      <div style={pdfBox}>
        <PdfView src={subjectPdf} page={page} accent={accent} />
      </div>
      <div style={bottomBar}>
        <button type="button" style={cta()} onClick={() => setStep('answer')}>✍️ J'ai fini, je réponds →</button>
      </div>
    </div>
  );
}

// ── Rendu PDF inline cross-plateforme (pdf.js) ───────────────────────────────
// Les navigateurs mobiles (iOS Safari, Android Chrome) n'affichent PAS un PDF
// dans une <iframe> : ils montrent un bouton « Ouvrir » à la place. On rend donc
// les pages nous-mêmes en <canvas> via pdf.js, lazy-importé (module lourd) au
// 1er affichage pour ne pas alourdir le bundle principal. On rend de `page`
// (la page de l'exo) jusqu'à la fin. Fallback lien « Ouvrir ↗ » si échec.
function PdfView({ src, page = 1, accent = '#C2410C' }) {
  const pagesRef = useRef(null);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'

  // pdf.js rastérise les pages à une largeur fixe. Quand le tiroir est "agrandi"
  // (100vw) le canvas n'est qu'étiré en CSS → flou. On re-rend donc à la nouvelle
  // largeur dès qu'elle change significativement (toggle agrandir, resize fenêtre).
  const [reflow, setReflow] = useState(0);
  const lastWidthRef = useRef(0);
  useEffect(() => {
    const el = pagesRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      if (!lastWidthRef.current) { lastWidthRef.current = w; return; } // baseline, pas de re-render
      if (Math.abs(w - lastWidthRef.current) > 40) { lastWidthRef.current = w; setReflow((n) => n + 1); }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    let task;
    (async () => {
      try {
        setStatus('loading');
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = (
          await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        ).default;
        task = pdfjs.getDocument({ url: src });
        const pdf = await task.promise;
        if (cancelled) return;
        const host = pagesRef.current;
        if (!host) return;
        host.replaceChildren();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = host.clientWidth || 600;
        const start = Math.min(Math.max(1, page | 0 || 1), pdf.numPages);
        for (let n = start; n <= pdf.numPages; n++) {
          const pg = await pdf.getPage(n);
          if (cancelled) return;
          const base = pg.getViewport({ scale: 1 });
          const viewport = pg.getViewport({ scale: (width / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.cssText = 'width:100%;height:auto;display:block;margin:0 auto 8px;';
          host.appendChild(canvas);
          await pg.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          if (cancelled) return;
        }
        setStatus('ready');
      } catch (_) {
        if (!cancelled) setStatus('error');
      }
    })();
    return () => { cancelled = true; try { task?.destroy?.(); } catch (_) { /* ignore */ } };
  }, [src, page, reflow]);

  const overlay = {
    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24,
    textAlign: 'center', color: 'var(--ink-500)', fontFamily: 'var(--font-ui)', fontSize: 14,
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflowY: 'auto', overflowX: 'hidden', background: '#fff' }}>
      <div ref={pagesRef} style={{ width: '100%' }} />
      {status === 'loading' && <div style={overlay}>Chargement du PDF…</div>}
      {status === 'error' && (
        <div style={overlay}>
          <p style={{ margin: 0 }}>Impossible d'afficher le PDF ici.</p>
          <a href={src} target="_blank" rel="noopener noreferrer" style={{ color: accent, fontWeight: 700 }}>
            Ouvrir le PDF ↗
          </a>
        </div>
      )}
    </div>
  );
}

export default AnnaleView;
