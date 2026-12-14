import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import './styles.css';
import { installWeb } from './lib/web';
import { loadCloudConfig } from './lib/cloud';

void Promise.allSettled([installWeb(), loadCloudConfig()]).finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>));
