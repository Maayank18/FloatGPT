import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { BesideDock } from './components/assistant/BesideDock.tsx';
import { FEATURE_FLAGS } from './config/featureFlags.ts';
import { startBlinkingTabFavicon } from './lib/tabFavicon.ts';

startBlinkingTabFavicon();

const besideDock = FEATURE_FLAGS.beside && new URLSearchParams(window.location.search).get('beside') === 'dock';

createRoot(document.getElementById('root')!).render(
  besideDock ? <BesideDock /> : (
    <StrictMode>
      <ErrorBoundary>
      <App />
      </ErrorBoundary>
    </StrictMode>
  ),
);
