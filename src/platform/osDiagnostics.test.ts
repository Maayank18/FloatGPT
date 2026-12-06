import { detectSystemDiagIntent, formatDiagMessage } from './osDiagnostics';

function assert(cond: boolean, name: string) {
  if (!cond) throw new Error(name);
  console.log('  PASS', name);
}

{
  console.log('OS diagnostics intent & formatting suite');

  // Original tests
  assert(detectSystemDiagIntent('aap merko bata sakte ho kitni RAM use ho rahi hai ?') === 'ram', 'hinglish kitni ram');
  assert(detectSystemDiagIntent('kitni ram use ho rahi hai') === 'ram', 'kitni ram');
  assert(detectSystemDiagIntent('can you tell me how much memory is being used right now') === 'ram', 'memory paraphrase');
  assert(detectSystemDiagIntent('check memory usage') === 'ram', 'memory usage');
  assert(detectSystemDiagIntent('cpu usage') === 'cpu', 'cpu');
  assert(detectSystemDiagIntent('battery percent') === 'battery', 'battery');
  assert(detectSystemDiagIntent('Help me design a marketing strategy') === null, 'not diag');
  assert(detectSystemDiagIntent('please send hi to mummy') === null, 'not ram');
  const lockMcq = `Q075. MCQ
Two processes use a shared integer as a lock by separately reading 0 then writing 1. Why is this incorrect?
- A. It prevents progress in every case;
- B. It requires virtual memory.
- C. Both can read 0 before either writes 1;
- D. Integer storage is impossible;`;
  assert(detectSystemDiagIntent(lockMcq) === null, 'lock mcq is not a ram reading');
  assert(detectSystemDiagIntent('Two processes use a shared integer as a lock. It requires virtual memory.') === null, 'study sentence is not ram');
  assert(detectSystemDiagIntent('how much ram is in use') === 'ram', 'ram in use still reads the pc');

  // Requirement 1: Battery Level
  assert(detectSystemDiagIntent('finding the battery level') === 'battery', 'finding the battery level');
  assert(detectSystemDiagIntent('what is my battery level') === 'battery', 'what is my battery level');
  assert(detectSystemDiagIntent('battery level') === 'battery', 'battery level');
  assert(detectSystemDiagIntent('how much battery is left') === 'battery', 'how much battery left');
  assert(detectSystemDiagIntent('check battery status') === 'battery', 'check battery status');

  // Requirement 2: Desktop Folders
  assert(detectSystemDiagIntent('how many folders are present on desktop') === 'desktop_folders', 'how many folders are present on desktop');
  assert(detectSystemDiagIntent('how many folders on my desktop') === 'desktop_folders', 'how many folders on my desktop');
  assert(detectSystemDiagIntent('count folders on desktop') === 'desktop_folders', 'count folders on desktop');
  assert(detectSystemDiagIntent('folders present on desktop') === 'desktop_folders', 'folders present on desktop');
  assert(detectSystemDiagIntent('desktop pe kitne folder hai') === 'desktop_folders', 'desktop pe kitne folder');

  // Requirement 3: Screen Recordings
  assert(detectSystemDiagIntent('how many screen recordings are there in totla') === 'screen_recordings', 'how many screen recordings are there in totla (typo-tolerant)');
  assert(detectSystemDiagIntent('how many screen recordings are there in total') === 'screen_recordings', 'how many screen recordings are there in total');
  assert(detectSystemDiagIntent('count screen recordings') === 'screen_recordings', 'count screen recordings');
  assert(detectSystemDiagIntent('screen recordings count') === 'screen_recordings', 'screen recordings count');
  assert(detectSystemDiagIntent('total screen recordings') === 'screen_recordings', 'total screen recordings');

  // Requirement 4: Which app taking too much RAM / Open task bar and check RAM
  assert(detectSystemDiagIntent('whihc app taking too much ram') === 'top_processes', 'whihc app taking too much ram (typo-tolerant)');
  assert(detectSystemDiagIntent('which app is taking too much ram') === 'top_processes', 'which app is taking too much ram');
  assert(detectSystemDiagIntent('what app is using the most ram') === 'top_processes', 'what app is using the most ram');
  assert(detectSystemDiagIntent('top ram apps') === 'top_processes', 'top ram apps');
  assert(detectSystemDiagIntent('open task bar and check how much ram is used') === 'open_taskmgr_and_ram', 'open task bar and check how much ram is used');
  assert(detectSystemDiagIntent('open task manager and check ram') === 'open_taskmgr_and_ram', 'open task manager and check ram');

  // Formatting Verifications
  const msgRam = formatDiagMessage('ram', {
    ok: true,
    ram: { totalGb: 15.7, usedGb: 12.2, freeGb: 3.5, percent: 78 }
  });
  assert(msgRam.includes('12.2'), 'formats used gb');
  assert(msgRam.includes('15.7'), 'formats total gb');

  const msgFolders = formatDiagMessage('desktop_folders', {
    ok: true,
    desktopFolders: {
      path: 'C:\\Users\\Mayank Garg\\OneDrive\\Desktop',
      count: 3,
      folders: ['AI projects', 'DSA Practice', 'Projects']
    }
  });
  assert(msgFolders.includes('3 folders'), 'formats desktop folder count');
  assert(msgFolders.includes('AI projects'), 'lists folder names');

  const flatFolders = formatDiagMessage('desktop_folders', {
    ok: true,
    path: 'C:\\Users\\Mayank Garg\\OneDrive\\Desktop',
    count: 9,
    folders: ['AI projects', 'LeetCode', 'Projects']
  });
  assert(flatFolders.includes('9 folders'), 'reads a flat desktop scan');
  assert(!flatFolders.startsWith('💻'), 'flat scan is not the generic PC line');

  const msgRecordings = formatDiagMessage('screen_recordings', {
    ok: true,
    screenRecordings: {
      count: 38,
      totalBytes: 2280000000,
      totalMb: 2174.4,
      totalGb: 2.12,
      locations: [{ dir: 'Videos\\Screen Recordings', count: 36 }, { dir: 'Videos', count: 2 }],
      recent: [{ name: 'demo.mp4', folder: 'Videos\\Screen Recordings', sizeMb: 24.5, date: '23/9/2026' }]
    }
  });
  assert(msgRecordings.includes('38 screen recordings'), 'formats screen recordings count');
  assert(msgRecordings.includes('2.12 GB'), 'formats recordings total size');
  assert(msgRecordings.includes('demo.mp4'), 'lists recent recording');

  const msgProcesses = formatDiagMessage('top_processes', {
    ok: true,
    ram: { totalGb: 15.7, usedGb: 12.6, freeGb: 3.1, percent: 80.2 },
    processes: [
      { name: 'msedge', displayName: 'Microsoft Edge', instances: 14, bytes: 2600000000, mb: 2479.5 },
      { name: 'Antigravity IDE', displayName: 'Antigravity IDE', instances: 16, bytes: 2500000000, mb: 2384.1 }
    ]
  });
  assert(msgProcesses.includes('Microsoft Edge'), 'shows top process name');
  assert(msgProcesses.includes('2.42 GB') || msgProcesses.includes('2479.5 MB'), 'shows process memory');

  const msgTaskMgr = formatDiagMessage('open_taskmgr_and_ram', {
    ok: true,
    taskManagerOpened: true,
    openedAppName: 'Task Manager',
    ram: { totalGb: 15.7, usedGb: 12.6, freeGb: 3.1, percent: 80.2 },
    processes: [
      { name: 'msedge', displayName: 'Microsoft Edge', instances: 14, bytes: 2600000000, mb: 2479.5 }
    ]
  });
  assert(msgTaskMgr.includes('Task Manager') && msgTaskMgr.includes('Opened'), 'confirms task manager launch');

  const msgBattery = formatDiagMessage('battery', {
    ok: true,
    battery: { percent: 34, charging: false, status: 1, statusText: 'Discharging (On Battery)' }
  });
  assert(msgBattery.includes('34%'), 'formats battery percent');
  assert(msgBattery.includes('Discharging (On Battery)'), 'formats battery statusText');

  assert(detectSystemDiagIntent('how many screenshots are present') === 'screenshots', 'screenshots count');
  assert(detectSystemDiagIntent('how many ss do i have') === 'screenshots', 'ss shorthand count');
  assert(detectSystemDiagIntent('how many folders and screenshots are present') === 'folders_and_screenshots', 'combined folders and screenshots');
  assert(detectSystemDiagIntent('how many folder and ss are present') === 'folders_and_screenshots', 'combined folder and ss');

  const msgShots = formatDiagMessage('folders_and_screenshots', {
    ok: true,
    desktopFolders: { path: 'C:\\Users\\Me\\Desktop', count: 2, folders: ['Projects', 'Notes'] },
    screenshots: {
      count: 4,
      totalBytes: 2097152,
      totalMb: 2,
      totalGb: 0,
      locations: [{ dir: 'Pictures\\Screenshots', count: 4 }],
      recent: [{ name: 'Screenshot 1.png', folder: 'Pictures\\Screenshots', sizeMb: 0.5, date: '06/12/2026' }]
    }
  });
  assert(msgShots.includes('2 folders') && msgShots.includes('4 screenshots'), 'formats combined folders and screenshots');

  assert(detectSystemDiagIntent('how many total folder , apllications are present in desktop i want the count') === 'desktop_items', 'desktop folders and applications with typo');
  assert(detectSystemDiagIntent('how many apps are on my desktop') === 'desktop_items', 'desktop applications count');

  const msgDesktopItems = formatDiagMessage('desktop_items', {
    ok: true,
    desktopItems: {
      paths: ['C:\\Users\\Mayank Garg\\OneDrive\\Desktop', 'C:\\Users\\Public\\Desktop'],
      total: 3,
      folderCount: 1,
      appCount: 2,
      fileCount: 0,
      folders: ['Projects'],
      apps: ['Antigravity IDE', 'Microsoft Edge'],
      files: [],
    }
  });
  assert(msgDesktopItems.includes('1 folder') && msgDesktopItems.includes('2 applications') && msgDesktopItems.includes('Antigravity IDE') && msgDesktopItems.includes('Microsoft Edge'), 'formats full desktop folders and apps');
  assert(
    msgDesktopItems.includes('| Category | Count |') &&
    msgDesktopItems.includes('\n- **Projects**') &&
    msgDesktopItems.includes('\n- **Antigravity IDE**') &&
    !msgDesktopItems.includes('• '),
    'renders markdown summary table and vertical bullet lists without inline wrapping'
  );
  assert(
    msgFolders.includes('\n- 📁 **AI projects**') &&
    msgRecordings.includes('\n- `demo.mp4`') &&
    msgShots.includes('\n- `Screenshot 1.png`'),
    'formats desktop folders, recordings, and screenshots as vertical markdown lists'
  );

  const staleMainFallback = formatDiagMessage('desktop_items', {
    ok: true,
    hostname: 'TEST-PC',
    ram: { totalGb: 16, usedGb: 8, freeGb: 8, percent: 50 },
  });
  assert(!staleMainFallback.includes('RAM:') && staleMainFallback.includes('Restart FloatGPT'), 'specific diag kind never falls back to system overview');

  console.log('ALL OS DIAGNOSTIC INTENT & FORMATTING TESTS PASSED! ✅');
}
