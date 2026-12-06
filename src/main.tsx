import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { enableFlagsFromSearch } from './featureFlags';

enableFlagsFromSearch(window.location.search);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
