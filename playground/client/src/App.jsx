import React, { useState } from 'react';
import { loadAccountProfile, logoutAccount, restoreAccountSession, saveAccountProfile, stripAccountProfile, subscribeAccountSession } from '../../../src/lib/accountSession';
import { SyncMerger } from '../../../src/sync/merger';
import { auth, signOut as firebaseSignOut } from '../../../src/lib/firebase';
import { INITIAL_STATE } from '../../../src/types';

// Import Views
import { AuthView } from './views/AuthView';
import { PlaygroundView } from './views/PlaygroundView';
import { HabitProfileDashboardView } from './views/HabitProfileDashboardView';
import { ApiKeysView } from './views/ApiKeysView';
import { applyPlaygroundVault } from './lib/playgroundVault';
import { DownloadView } from './views/DownloadView';
import { ManualView } from './views/ManualView';
import { AdminDashboardView, isAdminUser } from './views/AdminDashboardView';
import { NotFound404View } from './views/NotFound404View';
import { UpdateNotifier } from './components/UpdateNotifier';

// Import Layout Components
import { MainLayout } from './components/layout/MainLayout';
import { TopBar } from './components/layout/TopBar';
import { RightPanel } from './components/layout/RightPanel';

// Hooks
import { usePlayground } from './hooks/usePlayground';
import { useVoiceDictation } from './hooks/useVoiceDictation';

const applySharedAccount = (prev, stored) => {
  const local = prev || normalizeGlobalState({});
  const merged = SyncMerger.merge(local, stored?.profile || {});
  if (local.settings?.aiConfig?.apiKeys) {
    merged.settings.aiConfig.apiKeys = {
      ...merged.settings.aiConfig.apiKeys,
      ...local.settings.aiConfig.apiKeys,
    };
  }
  if (stored?.workspace) merged.workspaceMemory = stored.workspace;
  return merged;
};

const normalizeGlobalState = (raw) => {
  const source = raw || {};
  const settings = source.settings || {};
  const aiConfig = settings.aiConfig || {};
  const features = settings.features || {};

  return {
    ...INITIAL_STATE,
    ...source,
    goals: Array.isArray(source.goals) ? source.goals : INITIAL_STATE.goals,
    projects: Array.isArray(source.projects) ? source.projects : INITIAL_STATE.projects,
    tasks: Array.isArray(source.tasks) ? source.tasks : INITIAL_STATE.tasks,
    risks: Array.isArray(source.risks) ? source.risks : INITIAL_STATE.risks,
    resources: Array.isArray(source.resources) ? source.resources : INITIAL_STATE.resources,
    history: Array.isArray(source.history) ? source.history : INITIAL_STATE.history,
    messages: Array.isArray(source.messages) ? source.messages : INITIAL_STATE.messages,
    playgroundMessages: Array.isArray(source.playgroundMessages) ? source.playgroundMessages : INITIAL_STATE.playgroundMessages,
    recommendations: Array.isArray(source.recommendations) ? source.recommendations : INITIAL_STATE.recommendations,
    notifications: Array.isArray(source.notifications) ? source.notifications : INITIAL_STATE.notifications,
    knowledge: Array.isArray(source.knowledge) ? source.knowledge : INITIAL_STATE.knowledge,
    pastSessions: Array.isArray(source.pastSessions) ? source.pastSessions : (INITIAL_STATE.pastSessions || []),
    currentSessionId: source.currentSessionId || null,
    metrics: { ...INITIAL_STATE.metrics, ...(source.metrics || {}) },
    uiState: { ...INITIAL_STATE.uiState, ...(source.uiState || {}) },
    settings: {
      ...INITIAL_STATE.settings,
      ...settings,
      appearance: { ...INITIAL_STATE.settings.appearance, ...(settings.appearance || {}) },
      system: { ...INITIAL_STATE.settings.system, ...(settings.system || {}) },
      features: {
        ...INITIAL_STATE.settings.features,
        ...features,
        structuredOutputs: features.structuredOutputs ?? true,
        codeExecution: features.codeExecution ?? false,
        functionCalling: features.functionCalling ?? true,
        groundingWithHabitData: features.groundingWithHabitData ?? true,
      },
      productivity: { ...INITIAL_STATE.settings.productivity, ...(settings.productivity || {}) },
      accessibility: { ...INITIAL_STATE.settings.accessibility, ...(settings.accessibility || {}) },
      privacy: { ...INITIAL_STATE.settings.privacy, ...(settings.privacy || {}) },
      sync: { ...INITIAL_STATE.settings.sync, ...(settings.sync || {}) },
      aiConfig: {
        ...INITIAL_STATE.settings.aiConfig,
        ...aiConfig,
        apiKeys: { ...INITIAL_STATE.settings.aiConfig.apiKeys, ...(aiConfig.apiKeys || {}) },
        selectedModels: { ...INITIAL_STATE.settings.aiConfig.selectedModels, ...(aiConfig.selectedModels || {}) },
        parameters: {
          ...INITIAL_STATE.settings.aiConfig.parameters,
          ...(aiConfig.parameters || {}),
          systemInstruction: aiConfig.parameters?.systemInstruction || '',
          temperature: aiConfig.parameters?.temperature ?? 1.0,
          thinkingLevel: aiConfig.parameters?.thinkingLevel || 'High',
        },
      },
    },
  };
};

const isAdminUrlPath = () =>
  typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/admin';

function App() {
  const [activeMenu, setActiveMenu] = useState(() => (isAdminUrlPath() ? 'admin' : 'download'));
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(false);
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  
  // Auth State
  const [user, setUser] = useState(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [redirectError] = useState('');

  // Theme State
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'dark';
  });

  React.useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  // Unified State Sync
  const [globalState, setGlobalState] = useState(null);

  // Custom Hooks
  const { inputText, setInputText, isLoading, handleRun, startNewSession } = usePlayground(globalState, setGlobalState);
  const { isRecording, toggleRecording } = useVoiceDictation(setInputText, globalState, inputText);

  // Sync right panel state from global store once on load
  React.useEffect(() => {
    if (globalState?.uiState?.isRightPanelOpen !== undefined) {
      setIsRightPanelOpen(globalState.uiState.isRightPanelOpen);
    }
  }, [globalState?.sessionId]);

  React.useEffect(() => {
    const onPop = () => {
      setActiveMenu(isAdminUrlPath() ? 'admin' : 'download');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  React.useEffect(() => {
    let live = true;
    restoreAccountSession()
      .then(async (currentUser) => {
        if (!live) return;
        setUser(currentUser);
        if (!currentUser) {
          firebaseSignOut(auth).catch(() => {});
          setGlobalState(null);
          return;
        }
        const stored = await loadAccountProfile();
        if (!live) return;
        setGlobalState((prev) => applyPlaygroundVault(applySharedAccount(prev, stored)));
      })
      .catch(() => {
        if (live) setUser(null);
      })
      .finally(() => {
        if (live) setIsAuthLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  React.useEffect(() => subscribeAccountSession(async (currentUser) => {
    setUser(currentUser);
    setIsAuthLoading(false);
    if (!currentUser) {
      setGlobalState(null);
      return;
    }
    const stored = await loadAccountProfile().catch(() => ({ profile: null, workspace: null }));
    setGlobalState((prev) => applyPlaygroundVault(applySharedAccount(prev, stored)));
  }), []);

  const savedProfile = React.useRef('');
  React.useEffect(() => {
    if (!user || !globalState) return;
    const fingerprint = JSON.stringify(stripAccountProfile(globalState));
    if (fingerprint === savedProfile.current) return;
    const timer = setTimeout(() => {
      savedProfile.current = fingerprint;
      saveAccountProfile(globalState, globalState.workspaceMemory).catch((err) => {
        console.warn('[Account] profile save', err?.message || err);
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [user, globalState]);


  const navigateMenu = (next) => {
    setActiveMenu(next);
    if (typeof window !== 'undefined' && window.history?.pushState) {
      const targetPath = next === 'admin' ? '/admin' : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
  };

  if (isAuthLoading) {
    return <div className="h-screen w-full bg-bg flex items-center justify-center text-text-muted">Loading...</div>;
  }

  // Unidentified or non-owner visitors on /admin see a stealth 404 page with zero admin leak.
  if (isAdminUrlPath() && (!user || !isAdminUser(user))) {
    return <NotFound404View onGoHome={() => navigateMenu('download')} />;
  }

  if (!user) {
    return <AuthView initialError={redirectError} />;
  }

  const toggleRightPanel = async (open) => {
    setIsRightPanelOpen(open);
    if (globalState) {
      const newState = { ...globalState, uiState: { ...globalState.uiState, isRightPanelOpen: open } };
      setGlobalState(newState);
      saveAccountProfile(newState).catch((err) => console.warn('[Account] panel', err?.message || err));
    }
  };

  // Helper to render the active view
  const renderMainContent = () => {
    switch (activeMenu) {
      case 'admin':
        return isAdminUser(user) ? (
          <AdminDashboardView
            user={user}
            onBack={() => navigateMenu('download')}
          />
        ) : (
          <NotFound404View onGoHome={() => navigateMenu('download')} />
        );
      case 'manual':
      case 'docs':
        return (
          <ManualView
            onOpenDownload={() => navigateMenu('download')}
            onOpenKeys={() => navigateMenu('keys')}
          />
        );
      case 'keys':
        return <ApiKeysView globalState={globalState} setGlobalState={setGlobalState} />;
      case 'habit':
        return <HabitProfileDashboardView globalState={globalState} />;
      case 'playground':
        return (
          <PlaygroundView 
            isLeftPanelOpen={isLeftPanelOpen}
            setIsLeftPanelOpen={setIsLeftPanelOpen}
            isRightPanelOpen={isRightPanelOpen}
            toggleRightPanel={toggleRightPanel}
            globalState={globalState}
            setGlobalState={setGlobalState}
            inputText={inputText}
            setInputText={setInputText}
            handleRun={handleRun}
            isLoading={isLoading}
            activeMenu={activeMenu}
            isRecording={isRecording}
            toggleRecording={toggleRecording}
            startNewSession={startNewSession}
          />
        );
      case 'download':
      default:
        return (
          <DownloadView
            onOpenGuide={() => navigateMenu('manual')}
            onOpenKeys={() => navigateMenu('keys')}
          />
        );
    }
  };

  const handleSignOut = () => {
    logoutAccount().then(() => {
      setUser(null);
      setGlobalState(null);
      if (isAdminUrlPath()) {
        navigateMenu('download');
      }
    });
  };

  return (
    <MainLayout 
      rightPanel={
        activeMenu === 'playground' ? (
          <RightPanel 
            isRightPanelOpen={isRightPanelOpen}
            toggleRightPanel={toggleRightPanel}
            globalState={globalState}
            setGlobalState={setGlobalState}
          />
        ) : null
      }
    >
      <UpdateNotifier onUpdateClick={() => navigateMenu('download')} />
      <TopBar 
        activeMenu={activeMenu}
        setActiveMenu={navigateMenu}
        user={user}
        onSignOut={handleSignOut}
      />
      {renderMainContent()}
    </MainLayout>
  );
}

export default App;
