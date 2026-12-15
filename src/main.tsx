import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ApplicationProvider } from './app/context';
import { createRuntime } from './app/runtime.ts';
import { acquireSessionStorage } from './app/browser-storage.ts';
import './app/style.css';

const root = document.getElementById('root');
if (!root) throw new Error('The application mount point is missing.');
const runtime = createRuntime({request: (url, init) => fetch(url, init), host: window, events: window,
  storage: acquireSessionStorage(window),
  channel: typeof BroadcastChannel === 'undefined' ? undefined : () => new BroadcastChannel('job-agent-session')});
createRoot(root).render(<StrictMode><ApplicationProvider runtime={runtime}><App /></ApplicationProvider></StrictMode>);
