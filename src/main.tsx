import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyDarkMode, readDarkMode } from './darkMode';
import './styles.css';

applyDarkMode(document.documentElement, readDarkMode());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
