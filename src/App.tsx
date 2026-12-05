import React, { useEffect, useState } from 'react';
import { useAppStore } from './state/store';
import { FloatingAssistant } from './components/FloatingAssistant';
import { UpdateNotifier } from './components/UpdateNotifier';
import { ScreenCanvas } from './components/canvas/ScreenCanvas';
import { FEATURE_FLAGS } from './config/featureFlags';
import { updateFlowConfig } from './agent/flowEngine';
import { Sun, Moon } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { resolveTheme, THEME_NAMES } from './lib/themes';

export default function App() {
  const store = useAppStore();
  const isElectronEnv = typeof window !== 'undefined' && !!window.electronAPI;

  useEffect(() => {
    store.init();
    // Defer scheduler so first paint is not blocked by IndexedDB job recovery
    const startScheduler = () => {
      import('./agents/messenger').then(({ MessageScheduler }) => {
        MessageScheduler.init().catch(err => console.error('[App] MessageScheduler init error:', err));
      });
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    if (typeof idle === 'function') {
      idleId = idle(startScheduler, { timeout: 1500 });
    } else {
      timeoutId = setTimeout(startScheduler, 0);
    }
    return () => {
      if (idleId != null && typeof (window as any).cancelIdleCallback === 'function') {
        (window as any).cancelIdleCallback(idleId);
      }
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (!store.isLoaded) return;
    
    const root = document.documentElement;

    // Electron Desktop Mode — mark root for CSS overrides
    if (isElectronEnv) {
      root.setAttribute('data-electron', '');
      
      // Sync settings with Electron OS layer on startup
      if (window.electronAPI?.applySettings) {
        window.electronAPI.applySettings(store.state.settings);
      }
      if (window.electronAPI?.flow?.applyAgentSettings && store.state.settings.desktopAgent) {
        window.electronAPI.flow.applyAgentSettings(store.state.settings.desktopAgent);
      }
    }
    
    const agent = store.state.settings.desktopAgent;
    if (agent) {
      updateFlowConfig({
        aiProvider: agent.aiProvider || 'auto',
        cloudFallback: agent.cloudFallback !== false,
        orbAutoShow: agent.orbAutoShow !== false,
      });
    }

    // Theme Mode. Dark stays on :root. Retired Peach and Midnight map onto Cream and Dark.
    const theme = resolveTheme(store.state.settings.theme);
    root.classList.remove('light', 'cream', 'mocha', 'creative', 'peach', 'pistachio', 'midnight', 'harbor');
    if (theme !== 'dark') {
      root.classList.add(theme);
    }
    if (store.state.settings.theme !== theme) {
      store.setState(prev => ({
        ...prev,
        settings: { ...prev.settings, theme }
      }));
    }

    // Larger Text
    if (store.state.settings.accessibility?.largerTextMode) {
      root.classList.add('text-large');
    } else {
      root.classList.remove('text-large');
    }

    // Icon Style
    if (store.state.settings.appearance?.iconStyle === 'solid') {
      root.classList.add('icon-solid');
    } else {
      root.classList.remove('icon-solid');
    }

    // High Contrast Mode
    if (store.state.settings.accessibility?.highContrastMode) {
      root.classList.add('high-contrast');
    } else {
      root.classList.remove('high-contrast');
    }

    // Reduced Motion
    if (store.state.settings.accessibility?.reducedMotion) {
      root.classList.add('reduced-motion');
    } else {
      root.classList.remove('reduced-motion');
    }

    // Layout Density
    root.classList.remove('compact-density', 'dense-density', 'micro-density');
    if (store.state.settings.appearance?.panelDensity === 'compact') {
      root.classList.add('compact-density');
    } else if (store.state.settings.appearance?.panelDensity === 'dense') {
      root.classList.add('dense-density');
    } else if (store.state.settings.appearance?.panelDensity === 'micro') {
      root.classList.add('micro-density');
    }

    // Accent Color
    const colors = {
      indigo: { base: '#6366f1', hover: '#4f46e5', glow: 'rgba(99, 102, 241, 0.25)' },
      blue: { base: '#3b82f6', hover: '#2563eb', glow: 'rgba(59, 130, 246, 0.25)' },
      emerald: { base: '#10b981', hover: '#059669', glow: 'rgba(16, 185, 129, 0.25)' },
      rose: { base: '#f43f5e', hover: '#e11d48', glow: 'rgba(244, 63, 94, 0.25)' },
      amber: { base: '#f59e0b', hover: '#d97706', glow: 'rgba(245, 158, 11, 0.25)' },
    };
    
    const accent = store.state.settings.appearance?.accentColor || 'indigo';
    const selected = theme === 'creative'
      ? { base: '#ff5a1f', hover: '#e24a14', glow: 'rgba(255, 90, 31, 0.22)' }
      : (colors[accent as keyof typeof colors] || colors.indigo);

    root.style.setProperty('--accent', selected.base);
    root.style.setProperty('--accent-hover', selected.hover);
    root.style.setProperty('--accent-glow', selected.glow);

    if (isElectronEnv && window.electronAPI?.syncState) {
      window.electronAPI.syncState(store.state);
    }
  }, [store.state.settings, store.isLoaded]);

  const toggleTheme = () => {
    store.setState(prev => {
      const themes = THEME_NAMES;
      const currentIndex = themes.indexOf(resolveTheme(prev.settings.theme));
      const nextTheme = themes[(currentIndex + 1) % themes.length];
      return {
        ...prev,
        settings: {
          ...prev.settings,
          theme: nextTheme
        }
      };
    });
  };

  if (!store.isLoaded && !isElectronEnv) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-bg text-text-muted">
        <div className="animate-pulse flex flex-col items-center">
          <div className="w-12 h-12 rounded-full border-4 border-accent border-t-transparent animate-spin mb-4"></div>
          <span className="text-xs uppercase tracking-widest font-semibold">Initializing Neural Engine...</span>
        </div>
      </div>
    );
  }

  const reduceMotion = store.state.settings.accessibility?.reducedMotion === true;

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
    <div className={`flex h-screen w-full text-text-primary font-sans overflow-hidden items-center justify-center relative transition-colors duration-300${isElectronEnv ? '' : ' bg-bg'}`}>
      
      {/* Onboarding / Explainer Panel — hidden in Electron desktop mode */}
      {!isElectronEnv && (<>
      <div className="absolute top-0 left-0 bottom-0 w-full max-w-lg p-12 lg:p-16 flex flex-col justify-center z-0">
        <h1 className="text-3xl lg:text-4xl font-bold tracking-tight mb-4 text-text-primary">
          FloatGPT
        </h1>
        <p className="text-base text-text-secondary mb-10 leading-relaxed font-medium">
          Your own <span className="font-bold text-text-primary">persistent AI execution companion</span> — available throughout your laptop workflow, ready when you are, and designed to help you execute without missing critical deadlines.
        </p>

        <ul className="space-y-6">
          <li className="flex items-start gap-4">
            <div className="mt-1 w-2 h-2 rounded-full bg-accent shrink-0" />
            <p className="text-sm text-text-secondary leading-relaxed">
              Traditional tools are static. FloatGPT stays with you <span className="font-bold text-text-primary">throughout your workflow</span> — across desktop use, meetings, work sessions, and daily execution.
            </p>
          </li>
          <li className="flex items-start gap-4">
            <div className="mt-1 w-2 h-2 rounded-full bg-accent shrink-0" />
            <p className="text-sm text-text-secondary leading-relaxed">
              The <span className="font-bold text-text-primary">draggable orb</span> can be placed anywhere for maximum convenience and minimal distraction.
            </p>
          </li>
          <li className="flex items-start gap-4">
            <div className="mt-1 w-2 h-2 rounded-full bg-accent shrink-0" />
            <p className="text-sm text-text-secondary leading-relaxed">
              Simply <span className="font-bold text-text-primary">Click on Orb to explore more</span> your main workspace, manage tasks, and engage with your copilot.
            </p>
          </li>
          <li className="flex items-start gap-4">
            <div className="mt-1 w-2 h-2 rounded-full bg-accent shrink-0" />
            <p className="text-sm text-text-secondary leading-relaxed">
              FloatGPT autonomously helps you <span className="font-bold text-text-primary">plan / prioritize / recover</span> from delays and stay on course until the work is finished.
            </p>
          </li>
        </ul>
      </div>

      {/* Theme Toggle (Testing) */}
      <div className="absolute top-6 right-6 z-10 flex bg-panel border border-card-border rounded-lg p-1 shadow-sm">
        <button
          onClick={() => toggleTheme()}
          className={`px-3 py-1.5 flex items-center gap-2 rounded-md transition-colors text-xs font-medium uppercase tracking-wider ${store.state.settings.theme === 'light' ? 'bg-bg text-text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'}`}
        >
          <Sun className="w-3.5 h-3.5" /> Light
        </button>
        <button
          onClick={() => toggleTheme()}
          className={`px-3 py-1.5 flex items-center gap-2 rounded-md transition-colors text-xs font-medium uppercase tracking-wider ${store.state.settings.theme === 'dark' ? 'bg-bg text-text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'}`}
        >
          <Moon className="w-3.5 h-3.5" /> Dark
        </button>
      </div>

      {/* Background Shell (Empty Canvas) */}
      <div className="absolute inset-0 flex items-center justify-center opacity-10 pointer-events-none select-none">
        <div className="text-center">
          <div className="text-[120px] font-black tracking-tighter text-text-primary leading-none mb-4">FLOAT</div>
          <div className="text-sm font-semibold uppercase tracking-[0.4em] text-text-secondary">Copilot Active</div>
        </div>
      </div>
      </>)}

      <FloatingAssistant store={store} />
      {FEATURE_FLAGS.screenCanvas && <ScreenCanvas />}
      <UpdateNotifier />
    </div>
    </MotionConfig>
  );
}
