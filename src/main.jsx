import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './views/App.jsx';
import { LangProvider } from './lib/i18n';
import 'katex/dist/katex.min.css';
import './styles/sara-design.css';

// BrowserRouter à la racine de sara.education (bascule 2026-05-18, plus de basename).
// LangProvider injecte le contexte i18n (FR/EN) avec useTranslation hook.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LangProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </LangProvider>
  </React.StrictMode>
);
