import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import MobileApp from './MobileApp';
import './mobile.css';

// Service worker: avisos (Web Push) e instalação na tela inicial.
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/m-sw.js', { scope: '/' }).catch(() => undefined);

createRoot(document.getElementById('root')!).render(<StrictMode><MobileApp /></StrictMode>);
