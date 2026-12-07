import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyFlagParams } from './featureFlags';
import './styles.css';

try { applyFlagParams(window.location.search, localStorage); } catch { /* storage unavailable */ }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
