import React, { useEffect, useRef, useState } from 'react';
import { renderMarkdown } from '../lib/markdown';

// Rendu NATIF (React) des exercices ouverts `open_exercise`, en remplacement de
// l'iframe text2quiz (OpenExercise.svelte). Bénéfices : markdown multi-ligne +
// KaTeX intacts (plus d'aplatissement DSL), design Sara, capture de score par
// callback direct (plus de postMessage). Cf. adapter natif côté serveur
// (router.js → { native: { type:'open_exercise', questions } }).

// ── Correction auto (Levenshtein, copie depuis OpenExercise.svelte) ──
function levenshtein(a, b) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const m = a.length, n = b.length;
  let prev = new Array(n + 1), curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function similarityPct(ans, expected) {
  const a = String(ans || '').trim().toLowerCase();
  const b = String(expected || '').trim().toLowerCase();
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return Math.max(0, Math.round((1 - levenshtein(a, b) / maxLen) * 100));
}

// Seuil : 90 % si correction courte (≤ 8 chars, ex "4"/"Paris"), 80 % sinon.
function gradeAnswer(answer, correction) {
  const expected = String(correction || '').trim();
  const threshold = expected.length <= 8 ? 90 : 80;
  const similarity = answer ? similarityPct(answer, expected) : 0;
  const isCorrect = !!answer && similarity >= threshold;
  return { threshold, similarity, isCorrect };
}

const VALID_MODES = ['textarea', 'photo', 'audio'];
const speechSupported =
  typeof window !== 'undefined' &&
  ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

function OpenQuestionCard({ q, index, answer, onAnswer, validated, accent }) {
  const modes = (Array.isArray(q.inputModes) ? q.inputModes : ['textarea'])
    .map((m) => String(m).trim().toLowerCase())
    .filter((m) => VALID_MODES.includes(m));
  const hasTextarea = modes.length === 0 || modes.includes('textarea');
  const hasPhoto = modes.includes('photo');
  const hasAudio = modes.includes('audio');

  const cameraRef = useRef(null);
  const fileRef = useRef(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState(null);

  const speechRef = useRef(null);
  const [speechActive, setSpeechActive] = useState(false);
  const [speechError, setSpeechError] = useState(null);

  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  function onPhotoSelected(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    setPhotoFile(file);
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(URL.createObjectURL(file));
    setOcrError(null);
  }

  async function runOcr() {
    if (!photoFile || ocrBusy) return;
    setOcrBusy(true); setOcrError(null);
    try {
      const form = new FormData();
      form.append('image', photoFile);
      const r = await fetch('/api/ocr/manuscrit', { method: 'POST', body: form });
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        throw new Error(`OCR ${r.status}: ${txt.slice(0, 120)}`);
      }
      const data = await r.json();
      onAnswer(String(data.text || '').trim()); // corrigeable avant validation
    } catch (e) {
      setOcrError(e.message || 'Lecture impossible');
    } finally {
      setOcrBusy(false);
    }
  }

  function startSpeech() {
    if (!speechSupported || speechActive) return;
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Ctor();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results[0][0].transcript;
      onAnswer((answer ? answer.trimEnd() + ' ' : '') + transcript);
    };
    rec.onerror = (ev) => { setSpeechError(ev.error || 'micro'); setSpeechActive(false); };
    rec.onend = () => setSpeechActive(false);
    speechRef.current = rec;
    setSpeechError(null); setSpeechActive(true);
    try { rec.start(); } catch (e) { setSpeechActive(false); setSpeechError(e.message || 'start'); }
  }
  function stopSpeech() {
    try { speechRef.current && speechActive && speechRef.current.stop(); } catch (_) {}
    setSpeechActive(false);
  }

  const grade = validated ? gradeAnswer(answer, q.correction) : null;
  const boxBorder = !validated ? 'var(--line)'
    : grade.isCorrect ? '#1F9D55' : (answer ? '#D64545' : 'var(--line)');

  const btn = (bg, fg) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px',
    borderRadius: 'var(--r-md)', background: bg, color: fg, border: '1px solid var(--line-strong)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13,
  });

  return (
    <div style={{
      background: 'var(--surface)', border: `2px solid ${boxBorder}`,
      borderRadius: 'var(--r-md)', padding: '18px 20px', marginBottom: 16,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span style={{
          background: accent, color: '#fff', borderRadius: 999, padding: '2px 10px',
          fontFamily: 'var(--font-ui)', fontWeight: 700, fontSize: 12,
        }}>Question {index + 1}</span>
      </div>

      <div className="fiche-md t2q-open-md"
        style={{ fontFamily: 'var(--font-ui)', fontSize: 15, lineHeight: 1.6, color: 'var(--ink-900)' }}
        dangerouslySetInnerHTML={{ __html: renderMarkdown(q.exercise) }} />

      {hasTextarea && (
        <textarea
          value={answer}
          onChange={(e) => onAnswer(e.target.value)}
          disabled={validated}
          rows={3}
          placeholder="Ta réponse…"
          style={{
            width: '100%', marginTop: 12, padding: '10px 12px', borderRadius: 'var(--r-md)',
            border: '1px solid var(--line-strong)', fontFamily: 'var(--font-ui)', fontSize: 15,
            resize: 'vertical', minHeight: 80, background: validated ? 'var(--surface-2, #f7f7f7)' : '#fff',
          }}
        />
      )}

      {(hasPhoto || hasAudio) && !validated && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {hasPhoto && (
            <>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment"
                onChange={onPhotoSelected} style={{ display: 'none' }} />
              <input ref={fileRef} type="file" accept="image/*"
                onChange={onPhotoSelected} style={{ display: 'none' }} />
              <button type="button" style={btn(accent, '#fff')} onClick={() => cameraRef.current?.click()}>📷 Prendre en photo</button>
              <button type="button" style={btn('var(--surface)', 'var(--ink-900)')} onClick={() => fileRef.current?.click()}>📤 Téléverser</button>
            </>
          )}
          {hasAudio && (speechSupported
            ? <button type="button" style={btn(speechActive ? '#D64545' : '#E2A50F', '#fff')}
                onClick={speechActive ? stopSpeech : startSpeech}>
                {speechActive ? '⏹ Arrêter' : '🎤 Dicter'}
              </button>
            : <span style={{ fontSize: 13, color: 'var(--ink-500)' }}>🎤 Audio non supporté par ce navigateur.</span>
          )}
        </div>
      )}

      {hasPhoto && photoUrl && !validated && (
        <div style={{ marginTop: 10 }}>
          <img src={photoUrl} alt="Aperçu" style={{ maxHeight: 200, maxWidth: '100%', borderRadius: 6, border: '1px solid var(--line)' }} />
          <div style={{ marginTop: 8 }}>
            <button type="button" style={btn(accent, '#fff')} onClick={runOcr} disabled={ocrBusy}>
              {ocrBusy ? 'Analyse OCR…' : 'Lire la photo'}
            </button>
          </div>
          {ocrError && <p style={{ color: '#B00020', fontSize: 13, marginTop: 6 }}>Lecture impossible : {ocrError}</p>}
        </div>
      )}
      {speechError && !speechActive && (
        <p style={{ color: '#B00020', fontSize: 13, marginTop: 6 }}>Erreur micro : {speechError}</p>
      )}

      {validated && (
        <div style={{
          marginTop: 12, padding: '12px 14px', borderRadius: 'var(--r-md)',
          background: grade.isCorrect ? '#EAF7EE' : '#FBEAEA',
          border: `1px solid ${grade.isCorrect ? '#BFE3C9' : '#E5B4B4'}`,
        }}>
          <p style={{ fontWeight: 700, margin: 0, color: grade.isCorrect ? '#1F7A3D' : '#8A1F1F' }}>
            {grade.isCorrect ? '✅ Bonne réponse' : '❌ Réponse incorrecte'}
          </p>
          {answer && (
            <p style={{ fontSize: 13, margin: '6px 0 0', color: 'var(--ink-700)' }}>
              🎯 Similarité : <strong>{grade.similarity}%</strong>
              <span style={{ opacity: 0.7 }}> (seuil {grade.threshold}%)</span>
            </p>
          )}
          {q.correction && (
            <div style={{ marginTop: 8 }}>
              <em style={{ fontSize: 13, color: 'var(--ink-700)' }}>
                {grade.isCorrect ? 'Correction :' : 'Correction attendue :'}
              </em>
              <div className="fiche-md t2q-open-md"
                style={{ fontSize: 14, color: 'var(--ink-900)', marginTop: 4 }}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(q.correction) }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OpenExerciseView({ questions = [], accent = '#3D31D9', onResult }) {
  const [answers, setAnswers] = useState(() => questions.map(() => ''));
  const [validated, setValidated] = useState(false);
  const reportedRef = useRef(false);

  // Reset quand on change d'exercice (nouveau jeu de questions).
  useEffect(() => {
    setAnswers(questions.map(() => ''));
    setValidated(false);
    reportedRef.current = false;
  }, [questions]);

  function setAnswer(i, val) {
    setAnswers((prev) => { const next = prev.slice(); next[i] = val; return next; });
  }

  function validate() {
    if (validated) return;
    setValidated(true);
    if (reportedRef.current) return;
    reportedRef.current = true;
    const results = questions.map((q, i) => gradeAnswer(answers[i], q.correction));
    const correct = results.filter((r) => r.isCorrect).length;
    const total = questions.length;
    onResult?.({
      type: 'quiz-result',
      correct,
      total,
      success: total > 0 ? correct / total >= 0.8 : null,
    });
  }

  if (!questions.length) {
    return <p style={{ textAlign: 'center', padding: 40, color: 'var(--ink-500)' }}>Aucun exercice.</p>;
  }

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: '20px 24px' }}>
      {questions.map((q, i) => (
        <OpenQuestionCard key={i} q={q} index={i}
          answer={answers[i]} onAnswer={(v) => setAnswer(i, v)}
          validated={validated} accent={accent} />
      ))}
      {!validated && (
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <button type="button" onClick={validate}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, padding: '11px 24px',
              borderRadius: 999, background: accent, color: '#fff', border: 'none',
              cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 700, fontSize: 15,
            }}>
            Voir le résultat
          </button>
        </div>
      )}
    </div>
  );
}

export default OpenExerciseView;
