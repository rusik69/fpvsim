import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { useAppStore } from './ui/store';
import './styles.css';

useAppStore.getState().hydrate();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
