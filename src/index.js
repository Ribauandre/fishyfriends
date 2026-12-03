import React from 'react';
import ReactDOM from 'react-dom/client';
import './fonts.css';
import './index.css';
import App from './App';
import * as serviceWorkerRegistration from './serviceWorkerRegistration';
import { announceUpdate } from './utils/appUpdate';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Makes the site installable and keeps its static shell available offline; a new deploy is
// offered by the update banner (see serviceWorkerRegistration.js and utils/appUpdate.js).
serviceWorkerRegistration.register({ onUpdate: announceUpdate });
