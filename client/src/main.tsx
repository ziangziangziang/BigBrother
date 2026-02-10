import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import Playground from './Playground';
import './index.css';

const path = window.location.pathname.replace(/\/+$/, '');
const isPlaygroundRoute = path === '/ui/playground' || path === '/playground';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isPlaygroundRoute ? <Playground /> : <App />}
  </React.StrictMode>
);
