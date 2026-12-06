const { app, BrowserWindow, WebContentsView, ipcMain, session, dialog, shell, Notification, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawnSync, execFile } = require('node:child_process');
const { NsisUpdater } = require('electron-updater');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const fetch = require('cross-fetch');

let win;
let controlsView = null;
let activeControlPanel = '';
let savedProfile = null;
let activeProfile = null;
let appearancePrefs = { theme: 'red', accent: '', wallpaper: 'aurora', wallpaperImage: '', wallpaperImageName: '', roundness: 14, glow: true, calmMotion: false, compactChrome: false, showSidebar: true, showClock: false, showShortcuts: true, showHomeCards: true };
const tabs = new Map();
let activeId = null;
let nextId = 1;
const chromeHeight = 84;
const railWidth = 64;
let railVisible = true;
let compactChrome = false;
let toolbarVisible = true;
let pagePanelWidth = 0;
let historyKey = null;
let historySalt = null;
let historyEntries = [];
let updater = null;
let updaterCheckPromise = null;
let notifiedUpdateVersion = '';
let currentUpdateStatus = { state: 'idle' };
let failedProfileLogins = 0;
let profileLoginLockUntil = 0;
let adBlockEnabled = true;
let adBlockedCount = 0;
let popupProtection = true;
let redirectProtection = true;
let youtubeAdBlocking = true;
let youtubeSponsoredBlocking = true;
let youtubeOverlayBlocking = true;
let siteExceptions = new Set();
const blockedBySite = new Map();
let popupBlockedCount = 0;
let redirectBlockedCount = 0;
let adBlockSession = null;
let filterBlocker = null;
let filterState = { state: 'loading', listCount: 0, updatedAt: null, error: '' };
let filterRefreshPromise = null;
let filterRefreshTimer = null;
let previousCpuSnapshot = null;
let previousProcessCpu = new Map();
let previousProcessSampleAt = 0;
let nvidiaSmiPath = null;
const vpnTunnelName = 'TestBrowserInternet';
const vpnServiceName = `WireGuardTunnel$${vpnTunnelName}`;
const highPerformancePlanGuid = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const standardPowerPlanNames = {
  '381b4222-f694-41f0-9685-ff5bb260df2e': 'Ausbalanciert',
  '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c': 'Höchstleistung',
  'a1841308-3541-4fab-bc81-f71556f20b4a': 'Energiesparmodus'
};
let boosterRestoreOnQuit = true;

function runPowercfg(args) {
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'powercfg.exe');
  return spawnSync(executable, args, { encoding: 'utf8', windowsHide: true, timeout: 10000 });
}

function listPowerPlans() {
  const result = runPowercfg(['/list']);
  if (result.status !== 0) return [];
  const plans = [];
  for (const line of String(result.stdout || '').split(/\r?\n/)) {
    const match = line.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+\(([^)]+)\)(\s+\*)?/i);
    if (match) {
      const guid = match[1].toLowerCase();
      plans.push({ guid, name: standardPowerPlanNames[guid] || match[2], active: Boolean(match[3]) });
    }
  }
  return plans;
}

function activePowerPlan(plans = listPowerPlans()) {
  const listed = plans.find(plan => plan.active);
  if (listed) return listed;
  const result = runPowercfg(['/getactivescheme']);
  const guid = String(result.stdout || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0]?.toLowerCase();
  return guid ? (plans.find(plan => plan.guid === guid) || { guid, name: 'Aktiver Energiesparplan' }) : null;
}

function boosterStatePath() { return path.join(app.getPath('userData'), 'gaming-booster.json'); }

function readBoosterRecord() {
  try {
    const data = JSON.parse(fs.readFileSync(boosterStatePath(), 'utf8'));
    const validGuid = value => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
    return validGuid(data.previousPlan) && validGuid(data.boostPlan)
      ? { previousPlan: data.previousPlan.toLowerCase(), boostPlan: data.boostPlan.toLowerCase() }
      : null;
  } catch { return null; }
}

function getGameBoosterState() {
  const plans = listPowerPlans();
  const current = activePowerPlan(plans);
  const high = plans.find(plan => plan.guid === highPerformancePlanGuid);
  const record = readBoosterRecord();
  return {
    enabled: Boolean(record && current && current.guid === record.boostPlan),
    currentPlan: current?.name || 'Unbekannt',
    highPerformanceAvailable: Boolean(high),
    highPerformanceActive: current?.guid === highPerformancePlanGuid,
    highPerformanceName: high?.name || 'Höchstleistung'
  };
}

function setPowerPlan(guid) {
  const result = runPowercfg(['/setactive', guid]);
  if (result.status !== 0) throw new Error(String(result.stderr || result.stdout || 'Windows konnte den Energiesparplan nicht ändern.').trim());
}

function activateGameBooster() {
  const plans = listPowerPlans();
  const target = plans.find(plan => plan.guid === highPerformancePlanGuid);
  if (!target) return { error: 'Der Windows-Energiesparplan Höchstleistung ist auf diesem PC nicht verfügbar.' };
  const current = activePowerPlan(plans);
  if (!current) return { error: 'Der aktive Windows-Energiesparplan konnte nicht ermittelt werden.' };
  const record = { previousPlan: current.guid, boostPlan: target.guid };
  fs.mkdirSync(path.dirname(boosterStatePath()), { recursive: true });
  fs.writeFileSync(boosterStatePath(), JSON.stringify(record), 'utf8');
  try { setPowerPlan(target.guid); }
  catch (error) { try { fs.rmSync(boosterStatePath(), { force: true }); } catch {} return { error: error.message }; }
  return { ok: true, state: getGameBoosterState() };
}

function deactivateGameBooster(restore = false) {
  const record = readBoosterRecord();
  if (!record) return { ok: true, state: getGameBoosterState() };
  const current = activePowerPlan();
  if (current?.guid === record.boostPlan && record.previousPlan !== record.boostPlan) {
    try { setPowerPlan(record.previousPlan); }
    catch (error) {
      if (restore) return { ok: false, error: error.message };
      return { error: error.message };
    }
  }
  try { fs.rmSync(boosterStatePath(), { force: true }); } catch {}
  return { ok: true, state: getGameBoosterState() };
}

function findWireGuard() {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WireGuard', 'wireguard.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'WireGuard', 'wireguard.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'WireGuard', 'wireguard.exe')
  ];
  for (const candidate of candidates) if (candidate && fs.existsSync(candidate)) return candidate;
  const found = spawnSync('where.exe', ['wireguard.exe'], { encoding: 'utf8', windowsHide: true });
  const candidate = String(found.stdout || '').split(/\r?\n/).map(line => line.trim()).find(line => line && fs.existsSync(line));
  return candidate || '';
}

function readVpnState() {
  const wireguardPath = findWireGuard();
  if (!wireguardPath) return { installed: false, configured: false, connected: false };
  const query = spawnSync('sc.exe', ['query', vpnServiceName], { encoding: 'utf8', windowsHide: true });
  const text = `${query.stdout || ''}\n${query.stderr || ''}`;
  const state = text.match(/^\s*(?:STATE|STATUS)\s*:\s*(\d+)/im);
  return { installed: true, configured: Boolean(state), connected: state?.[1] === '4' };
}

function psLiteral(value) { return `'${String(value).replace(/'/g, "''")}'`; }

function runElevated(executable, args) {
  const argumentLine = args.map(value => `"${String(value).replace(/"/g, '""')}"`).join(' ');
  const command = `$ErrorActionPreference='Stop'; $p=Start-Process -FilePath ${psLiteral(executable)} -ArgumentList ${psLiteral(argumentLine)} -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode`;
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    throw new Error(detail || (result.status === 1 ? 'Administratorfreigabe abgebrochen oder VPN-Befehl fehlgeschlagen.' : `VPN-Befehl beendet mit Code ${result.status}.`));
  }
}

function validateWireGuardConfig(config) {
  const text = config.toString('utf8');
  if (!(/^\s*\[Interface\]/im.test(text) && /^\s*\[Peer\]/im.test(text)
    && /^\s*PrivateKey\s*=/im.test(text) && /^\s*PublicKey\s*=/im.test(text)
    && /^\s*Endpoint\s*=/im.test(text))) return 'Diese Datei sieht nicht wie eine vollständige WireGuard-Konfiguration aus.';
  const allowedIps = [...text.matchAll(/^\s*AllowedIPs\s*=\s*([^\r\n#;]+)/gim)].map(match => match[1]).join(',');
  if (!allowedIps.includes('0.0.0.0/0')) return 'Die Datei leitet nicht den gesamten IPv4-Verkehr durch den VPN-Tunnel.';
  if (!allowedIps.includes('::/0')) return 'Diese Konfiguration enthält keine IPv6-Route. Lade beim Anbieter eine aktuelle WireGuard-Datei herunter, damit IPv6 nicht außerhalb des Tunnels läuft.';
  return '';
}

function isBrowserChromeSender(event) {
  return Boolean(win && !win.isDestroyed() && (event.sender === win.webContents || (controlsView && !controlsView.webContents.isDestroyed() && event.sender === controlsView.webContents)));
}

function sampleSystemCpu() {
  const cpus = os.cpus();
  const current = cpus.map(cpu => Object.values(cpu.times).reduce((sum, value) => sum + value, 0));
  const idle = cpus.reduce((sum, cpu) => sum + cpu.times.idle, 0);
  const total = current.reduce((sum, value) => sum + value, 0);
  let percent = null;
  if (previousCpuSnapshot) {
    const deltaTotal = total - previousCpuSnapshot.total;
    const deltaIdle = idle - previousCpuSnapshot.idle;
    if (deltaTotal > 0) percent = Math.max(0, Math.min(100, Math.round((1 - deltaIdle / deltaTotal) * 100)));
  }
  previousCpuSnapshot = { total, idle };
  return percent;
}

function readWindowsProcesses() {
  const script = `$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $skip=@('NOVA BETA','explorer','SearchHost','StartMenuExperienceHost','ShellExperienceHost','ApplicationFrameHost','TextInputHost','LockApp'); $items=@(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -and $skip -notcontains $_.ProcessName } | ForEach-Object { $exe=''; try{$exe=$_.Path}catch{}; $cpu=0.0; try{if($null -ne $_.CPU){$cpu=[double]$_.CPU}}catch{}; [pscustomobject]@{pid=[int]$_.Id;name=[string]$_.ProcessName;title=[string]$_.MainWindowTitle;cpuSeconds=$cpu;memoryBytes=[long]$_.WorkingSet64;path=[string]$exe} }); @{processes=$items} | ConvertTo-Json -Compress -Depth 3`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve([]);
      try {
        const parsed = JSON.parse(stdout.trim() || '{}');
        resolve(Array.isArray(parsed.processes) ? parsed.processes : parsed.processes ? [parsed.processes] : []);
      } catch { resolve([]); }
    });
  });
}

function findNvidiaSmi() {
  if (nvidiaSmiPath !== null) return nvidiaSmiPath;
  const candidates = [
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')
  ];
  nvidiaSmiPath = candidates.find(candidate => fs.existsSync(candidate)) || '';
  if (!nvidiaSmiPath) {
    const found = spawnSync('where.exe', ['nvidia-smi.exe'], { encoding: 'utf8', windowsHide: true });
    nvidiaSmiPath = String(found.stdout || '').split(/\r?\n/).map(line => line.trim()).find(line => line && fs.existsSync(line)) || '';
  }
  return nvidiaSmiPath;
}

function readGpuStats() {
  const executable = findNvidiaSmi();
  if (!executable) return Promise.resolve({ available: false, name: 'GPU-Treiberwerte nicht verfügbar' });
  const fields = ['name', 'utilization.gpu', 'memory.used', 'memory.total', 'temperature.gpu'];
  return new Promise(resolve => {
    execFile(executable, [`--query-gpu=${fields.join(',')}`, '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true, timeout: 3500, maxBuffer: 128 * 1024 }, (error, stdout) => {
      if (error || !stdout.trim()) return resolve({ available: false, name: 'GPU-Treiberwerte nicht verfügbar' });
      const values = stdout.trim().split(/\r?\n/)[0].split(',').map(value => value.trim());
      const numeric = value => /^\d+(?:\.\d+)?$/.test(value || '') ? Number(value) : null;
      resolve({
        available: true,
        name: values[0] || 'NVIDIA-Grafikkarte',
        utilization: numeric(values[1]),
        memoryUsedMb: numeric(values[2]),
        memoryTotalMb: numeric(values[3]),
        temperatureC: numeric(values[4])
      });
    });
  });
}

async function collectPerformanceStats() {
  const now = Date.now();
  const [rawProcesses, gpu] = await Promise.all([readWindowsProcesses(), readGpuStats()]);
  const elapsedSeconds = previousProcessSampleAt ? Math.max(0.25, (now - previousProcessSampleAt) / 1000) : 0;
  const processorCount = Math.max(1, os.cpus().length);
  const nextCpu = new Map();
  const processes = rawProcesses.map(item => {
    const pid = Number(item.pid);
    const cpuSeconds = Number(item.cpuSeconds) || 0;
    const oldCpu = previousProcessCpu.get(pid);
    const cpuPercent = oldCpu && elapsedSeconds > 0
      ? Math.max(0, Math.min(100, Math.round(((cpuSeconds - oldCpu) / elapsedSeconds / processorCount) * 100)))
      : null;
    nextCpu.set(pid, cpuSeconds);
    const processName = String(item.name || 'App');
    const title = String(item.title || processName).slice(0, 180);
    const executablePath = String(item.path || '');
    const likelyGame = /\\steamapps\\common\\|\\epic games\\|\\xboxgames\\|\\riot games\\|\\battle\.net\\|\\ubisoft game launcher\\/i.test(executablePath)
      || /valorant|fortnite|counter.?strike|cs2|csgo|minecraft|eldenring|overwatch|cyberpunk|apex|dota|leagueoflegends|rocketleague|warzone|pubg|starfield|gameclient|unreal|unityplayer/i.test(`${processName} ${title}`);
    return { pid, name: processName, title, cpuPercent, memoryMb: Math.round((Number(item.memoryBytes) || 0) / 1024 / 1024), likelyGame };
  });
  previousProcessCpu = nextCpu;
  previousProcessSampleAt = now;
  processes.sort((a, b) => Number(b.likelyGame) - Number(a.likelyGame) || (b.cpuPercent || 0) - (a.cpuPercent || 0));
  const memoryTotal = os.totalmem();
  const memoryUsed = memoryTotal - os.freemem();
  return {
    cpuPercent: sampleSystemCpu(),
    memoryUsedMb: Math.round(memoryUsed / 1024 / 1024),
    memoryTotalMb: Math.round(memoryTotal / 1024 / 1024),
    memoryPercent: Math.round(memoryUsed / memoryTotal * 100),
    gpu,
    processes: processes.slice(0, 12),
    collectedAt: now
  };
}

const adAndTrackerHosts = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
  'googletagservices.com', 'adnxs.com', 'criteo.com', 'taboola.com',
  'outbrain.com', 'adsrvr.org', 'scorecardresearch.com', 'zedo.com',
  'amazon-adsystem.com', 'adform.net', 'hotjar.com'
];

function hostMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function requestSiteHost(details) {
  for (const candidate of [details.initiatorOrigin, details.referrer]) {
    try {
      const host = new URL(candidate).hostname.toLowerCase();
      if (host) return host;
    } catch {}
  }
  return '';
}

function isExceptedSite(host) {
  return Boolean(host && [...siteExceptions].some(exception => hostMatches(host, exception)));
}

const youtubeDomains = ['youtube.com', 'youtube-nocookie.com'];
const youtubeMediaDomains = ['googlevideo.com', 'ytimg.com', 'youtubei.googleapis.com', 'youtube.googleapis.com'];

function isYoutubeHost(host) {
  return youtubeDomains.some(domain => hostMatches(host, domain));
}

function isYoutubeUrl(value) {
  try { return isYoutubeHost(new URL(value).hostname.toLowerCase()); } catch { return false; }
}

function isYoutubeAdRequest(details) {
  if (!youtubeAdBlocking) return false;
  try {
    const url = new URL(details.url);
    const requestPath = url.pathname.toLowerCase();
    return isYoutubeHost(url.hostname.toLowerCase())
      && (requestPath.startsWith('/pagead/')
        || requestPath.startsWith('/ptracking')
        || requestPath.startsWith('/api/stats/ads'));
  } catch { return false; }
}

function applyYoutubeCosmetics(view) {
  if (!view || view.webContents.isDestroyed()) return;
  let pageHost = '';
  try { pageHost = new URL(view.webContents.getURL()).hostname.toLowerCase(); } catch { return; }
  if (!isYoutubeHost(pageHost)) return;
  const enabled = adBlockEnabled && !isExceptedSite(pageHost);
  const rules = [];
  if (enabled && (youtubeAdBlocking || youtubeSponsoredBlocking)) rules.push('ytd-promoted-sparkles-web-renderer,ytd-promoted-video-renderer,ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-display-ad-renderer,ytd-action-companion-ad-renderer,ytd-banner-promo-renderer,ytd-statement-banner-renderer,#masthead-ad,#player-ads,.ytp-ad-module');
  if (enabled && (youtubeAdBlocking || youtubeOverlayBlocking)) rules.push('.ytp-ad-overlay-container,.ytp-ad-overlay-slot,.ytp-ad-text-overlay,.ytp-ad-preview-container');
  const css = rules.length ? `${rules.join(',')} { display:none !important; }` : '';
  const runAdSkip = enabled && youtubeAdBlocking;
  const script = `(()=>{const active=${runAdSkip};let style=document.getElementById('nova-youtube-ad-style');if(!style){style=document.createElement('style');style.id='nova-youtube-ad-style';(document.head||document.documentElement).appendChild(style)}style.textContent=${JSON.stringify(css)};if(window.__novaYoutubeAdSkipTimer){clearInterval(window.__novaYoutubeAdSkipTimer);window.__novaYoutubeAdSkipTimer=0}if(window.__novaYoutubeAdObserver){window.__novaYoutubeAdObserver.disconnect();window.__novaYoutubeAdObserver=null}if(!active)return;let lastCheck=0;const trySkip=()=>{const now=performance.now();if(now-lastCheck<120)return;lastCheck=now;const buttons=document.querySelectorAll('#movie_player .ytp-ad-skip-button-modern,#movie_player .ytp-skip-ad-button,#movie_player .ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,.ytp-ad-skip-button');for(const button of buttons){const rect=button.getBoundingClientRect();const disabled=button.disabled||button.getAttribute('aria-disabled')==='true';if(!disabled&&rect.width>0&&rect.height>0){button.click();return}}const close=document.querySelector('#movie_player.ad-showing .ytp-ad-overlay-close-button,#movie_player.ad-interrupting .ytp-ad-overlay-close-button');if(close&&close.getBoundingClientRect().width>0)close.click()};trySkip();window.__novaYoutubeAdSkipTimer=setInterval(trySkip,500);window.__novaYoutubeAdObserver=new MutationObserver(trySkip);window.__novaYoutubeAdObserver.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','disabled','aria-disabled']})})()`;
  view.webContents.executeJavaScript(script).catch(() => {});
}


function publishFilterState() {
  if (win && !win.isDestroyed()) win.webContents.send('browser:adblock-filter-state', filterState);
}

function countBlockedRequest(siteHost = '') {
  adBlockedCount += 1;
  if (siteHost) blockedBySite.set(siteHost, (blockedBySite.get(siteHost) || 0) + 1);
  if (win && !win.isDestroyed()) {
    win.webContents.send('browser:adblock-count', {
      total: adBlockedCount,
      siteHost,
      site: siteHost ? blockedBySite.get(siteHost) : 0,
      popupBlocked: popupBlockedCount,
      redirectBlocked: redirectBlockedCount
    });
  }
}

function fallbackFilter(details, callback) {
  if (!adBlockEnabled) return callback({});
  const siteHost = requestSiteHost(details);
  if (isExceptedSite(siteHost)) return callback({});
  if (isYoutubeAdRequest(details)) {
    countBlockedRequest(siteHost || 'youtube.com');
    return callback({ cancel: true });
  }
  try {
    const host = new URL(details.url).hostname.toLowerCase();
    if (adAndTrackerHosts.some(domain => hostMatches(host, domain))) {
      countBlockedRequest(siteHost);
      return callback({ cancel: true });
    }
  } catch {}
  callback({});
}

function activateFilterBlocker(blocker, ses) {
  if (filterBlocker?.isBlockingEnabled(ses)) filterBlocker.disableBlockingInSession(ses);
  // The Ghostery engine becomes the single webRequest owner. Its standard
  // filter rules are complemented with a small local fallback list.
  ses.webRequest.onBeforeRequest(null);
  const originalOnBeforeRequest = blocker.onBeforeRequest.bind(blocker);
  const originalCosmeticFilters = blocker.onInjectCosmeticFilters.bind(blocker);
  blocker.onInjectCosmeticFilters = (event, url, backgroundMessage) =>
    originalCosmeticFilters(event, url, backgroundMessage);
  blocker.onBeforeRequest = (details, callback) => {
    if (!adBlockEnabled) return callback({});
    const siteHost = requestSiteHost(details);
    if (isExceptedSite(siteHost)) return callback({});
    if (isYoutubeAdRequest(details)) {
      countBlockedRequest(siteHost || 'youtube.com');
      return callback({ cancel: true });
    }
    originalOnBeforeRequest(details, response => {
      if (response.cancel || response.redirectURL) return callback(response);
      try {
        const host = new URL(details.url).hostname.toLowerCase();
        if (adAndTrackerHosts.some(domain => hostMatches(host, domain))) {
          countBlockedRequest(siteHost);
          return callback({ cancel: true });
        }
      } catch {}
      callback(response);
    });
  };
  blocker.on('request-blocked', request => {
    countBlockedRequest(requestSiteHost(request._originalRequestDetails || {}));
  });
  filterBlocker = blocker;
  if (adBlockEnabled) blocker.enableBlockingInSession(ses);
}

function scheduleFilterRefresh(delay) {
  clearTimeout(filterRefreshTimer);
  filterRefreshTimer = setTimeout(() => refreshFilterLists(), Math.max(60_000, delay));
  filterRefreshTimer.unref?.();
}

async function refreshFilterLists() {
  if (filterRefreshPromise) return filterRefreshPromise;
  const ses = adBlockSession;
  if (!ses) return filterState;
  filterState = { ...filterState, state: filterBlocker ? 'updating' : 'loading', error: '' };
  publishFilterState();
  filterRefreshPromise = (async () => {
    try {
      const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
      const userData = app.getPath('userData');
      const cachePath = path.join(userData, 'adblock-engine.bin');
      const infoPath = path.join(userData, 'adblock-engine-info.json');
      await fs.promises.mkdir(userData, { recursive: true });
      await fs.promises.writeFile(cachePath, blocker.serialize());
      const updatedAt = new Date().toISOString();
      await fs.promises.writeFile(infoPath, JSON.stringify({ updatedAt, listCount: blocker.lists.size }));
      activateFilterBlocker(blocker, ses);
      filterState = { state: 'ready', listCount: blocker.lists.size, updatedAt, error: '' };
      publishFilterState();
      scheduleFilterRefresh(24 * 60 * 60 * 1000);
    } catch (error) {
      console.warn('NOVA BETA: Filterlisten konnten nicht aktualisiert werden:', error.message);
      filterState = {
        ...filterState,
        state: filterBlocker ? 'ready' : 'fallback',
        error: filterBlocker ? 'Aktualisierung fehlgeschlagen; letzter Filterstand bleibt aktiv.' : 'Filterlisten nicht erreichbar; einfache lokale Filter aktiv.'
      };
      publishFilterState();
      scheduleFilterRefresh(6 * 60 * 60 * 1000);
    } finally {
      filterRefreshPromise = null;
    }
    return filterState;
  })();
  return filterRefreshPromise;
}

async function configureAdBlock(ses) {
  adBlockSession = ses;
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, fallbackFilter);
  const userData = app.getPath('userData');
  const cachePath = path.join(userData, 'adblock-engine.bin');
  const infoPath = path.join(userData, 'adblock-engine-info.json');
  let cacheAge = Infinity;
  try {
    const cached = await fs.promises.readFile(cachePath);
    const blocker = ElectronBlocker.deserialize(cached);
    let info = {};
    try { info = JSON.parse(await fs.promises.readFile(infoPath, 'utf8')); } catch {}
    cacheAge = info.updatedAt ? Date.now() - Date.parse(info.updatedAt) : Infinity;
    activateFilterBlocker(blocker, ses);
    filterState = { state: 'ready', listCount: blocker.lists.size, updatedAt: info.updatedAt || null, error: '' };
    publishFilterState();
  } catch {}
  if (cacheAge > 24 * 60 * 60 * 1000) {
    refreshFilterLists();
  } else {
    scheduleFilterRefresh(24 * 60 * 60 * 1000 - cacheAge);
  }
}

function updateStatus(state, details = {}) {
  currentUpdateStatus = { state, ...details };
  if (win && !win.isDestroyed()) win.webContents.send('browser:update', currentUpdateStatus);
  if (controlsView && !controlsView.webContents.isDestroyed()) controlsView.webContents.send('browser:update', currentUpdateStatus);
}

function checkForUpdates() {
  if (!updater) return Promise.resolve({ error: 'Updateprüfung ist in dieser Version nicht verfügbar.' });
  if (currentUpdateStatus.state === 'ready') return Promise.resolve({ state: 'ready', version: currentUpdateStatus.version });
  if (updaterCheckPromise) return updaterCheckPromise;
  updaterCheckPromise = updater.checkForUpdates().catch(error => {
    console.error('NOVA BETA updater:', error);
    updateStatus('error', { message: error.message || 'Updateprüfung fehlgeschlagen.' });
    return { error: error.message || 'Updateprüfung fehlgeschlagen.' };
  }).finally(() => { updaterCheckPromise = null; });
  return updaterCheckPromise;
}

function configureUpdater() {
  if (!app.isPackaged) return;
  try {
    updater = new NsisUpdater({ provider: 'github', owner: 'salchowtamino758-ui', repo: 'NOVA-BETA' });
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => updateStatus('checking'));
    updater.on('update-available', info => updateStatus('downloading', { version: info.version }));
    updater.on('download-progress', progress => updateStatus('downloading', { percent: Math.round(progress.percent) }));
    updater.on('update-not-available', () => updateStatus('current'));
    updater.on('update-downloaded', info => {
      updateStatus('ready', { version: info.version });
      if (Notification.isSupported() && notifiedUpdateVersion !== info.version) {
        notifiedUpdateVersion = info.version;
        const notification = new Notification({
          title: 'NOVA BETA',
          body: 'Ein Update ist bereit. Browser neu starten und Update durchführen.'
        });
        notification.on('click', () => {
          if (!win || win.isDestroyed()) return;
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        });
        notification.show();
      }
    });
    updater.on('error', error => {
      console.error('NOVA BETA updater:', error);
      updateStatus('error');
    });
    checkForUpdates();
    const updateCheckTimer = setInterval(checkForUpdates, 15 * 60 * 1000);
    updateCheckTimer.unref?.();
  } catch (error) {
    console.error('NOVA BETA updater configuration:', error);
  }
}

function safeUrl(input) {
  const value = String(input || '').trim();
  if (!value) return 'https://www.google.com';
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[\w-]+\.[\w.-]+(?::\d+)?(?:\/.*)?$/.test(value) && !value.includes(' ')) return `https://${value}`;
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
}

function browserProfilePath() { return path.join(app.getPath('userData'), 'browser-profile.json'); }

function normalizeProfileImage(value) {
  if (typeof value !== 'string' || value.length > 2_800_000) return '';
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/]+=*)$/i);
  if (!match) return '';
  let bytes;
  try { bytes = Buffer.from(match[2], 'base64'); } catch { return ''; }
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) return '';
  const mime = match[1].toLowerCase();
  const valid = mime === 'jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : mime === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  return valid ? `data:image/${mime};base64,${bytes.toString('base64')}` : '';
}

function publicProfile(profile = savedProfile) {
  if (!profile) return null;
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    name: `${profile.firstName} ${profile.lastName}`,
    age: profile.age,
    avatarDataUrl: profile.avatarDataUrl,
    frameUnlocked: Boolean(profile.frameUnlocked),
    profileFrame: profile.profileFrame === 'sakura-dragon' ? 'sakura-dragon' : 'none',
    banned: Boolean(profile.banned),
    createdAt: profile.createdAt
  };
}

function profileState() {
  return { exists: Boolean(savedProfile), loggedIn: Boolean(activeProfile), profile: publicProfile() };
}

function notifyProfileState() {
  if (win && !win.isDestroyed()) win.webContents.send('browser:profile-state', profileState());
}

function saveBrowserProfile(profile) {
  const filePath = browserProfilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(profile), { mode: 0o600 });
  try { fs.renameSync(tempPath, filePath); }
  catch { fs.copyFileSync(tempPath, filePath); fs.unlinkSync(tempPath); }
}

function loadBrowserProfile() {
  try {
    const saved = JSON.parse(fs.readFileSync(browserProfilePath(), 'utf8'));
    const firstName = typeof saved.firstName === 'string' ? saved.firstName.trim().slice(0, 32) : '';
    const lastName = typeof saved.lastName === 'string' ? saved.lastName.trim().slice(0, 32) : '';
    const salt = Buffer.from(String(saved.passwordSalt || ''), 'base64');
    const passwordHash = Buffer.from(String(saved.passwordHash || ''), 'base64');
    const avatarDataUrl = normalizeProfileImage(saved.avatarDataUrl);
    const age = Number(saved.age);
    if (saved.version !== 2 || !firstName || !lastName || !Number.isInteger(age) || age < 1 || age > 120
      || !avatarDataUrl || salt.length !== 16 || passwordHash.length !== 64) return null;
    return {
      version: 2, firstName, lastName, age, avatarDataUrl,
      passwordSalt: salt.toString('base64'), passwordHash: passwordHash.toString('base64'),
      frameUnlocked: Boolean(saved.frameUnlocked),
      profileFrame: saved.frameUnlocked && saved.profileFrame === 'sakura-dragon' ? 'sakura-dragon' : 'none',
      banned: Boolean(saved.banned),
      createdAt: Number(saved.createdAt) || Date.now()
    };
  } catch { return null; }
}

function passwordMatches(profile, password) {
  if (!profile || typeof password !== 'string' || password.length > 1024) return false;
  try {
    const salt = Buffer.from(profile.passwordSalt, 'base64');
    const expected = Buffer.from(profile.passwordHash, 'base64');
    const actual = crypto.scryptSync(password, salt, 64);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch { return false; }
}

function openProfileSession() {
  activeProfile = savedProfile;
  activeId = makeTab();
  layout();
  sendState();
  notifyProfileState();
}

function logoutProfile() {
  closeControlPanel();
  for (const { view } of tabs.values()) {
    try { win.contentView.removeChildView(view); } catch {}
    try { view.webContents.close(); } catch {}
  }
  tabs.clear();
  activeId = null;
  activeProfile = null;
  layout();
  sendState();
  notifyProfileState();
  return profileState();
}

function sendState() {
  if (!win || win.isDestroyed()) return;
  const list = [...tabs.values()].map(({ id, view, url, title, loading, error }) => ({
    id, url, title: title || 'Neuer Tab', loading,
    error: error || '',
    kind: 'web',
    canGoBack: view.webContents.canGoBack(), canGoForward: view.webContents.canGoForward()
  }));
  win.webContents.send('browser:state', { tabs: list, activeId });
}

function historyFilePath() { return path.join(app.getPath('userData'), 'history.enc'); }

function getHistoryState() {
  return {
    configured: fs.existsSync(historyFilePath()),
    unlocked: Boolean(historyKey),
    entries: historyKey ? historyEntries.slice(0, 1000) : []
  };
}

function sendHistoryState() {
  if (win && !win.isDestroyed()) win.webContents.send('browser:history-state', getHistoryState());
}

function saveEncryptedHistory() {
  if (!historyKey || !historySalt) return false;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', historyKey, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(historyEntries), 'utf8'), cipher.final()]);
  const envelope = JSON.stringify({
    version: 1,
    salt: historySalt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64')
  });
  const filePath = historyFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, envelope, { mode: 0o600 });
  try { fs.renameSync(tempPath, filePath); }
  catch { fs.copyFileSync(tempPath, filePath); fs.unlinkSync(tempPath); }
  return true;
}

function configureHistoryPassword(password) {
  if (typeof password === 'string' && password.length > 1024) return { error: 'Das Passwort darf höchstens 1024 Zeichen lang sein.' };
  if (typeof password !== 'string' || password.length < 8) return { error: 'Das Passwort muss mindestens 8 Zeichen lang sein.' };
  const filePath = historyFilePath();
  if (fs.existsSync(filePath)) return { error: 'Für den Verlauf ist bereits ein Passwort eingerichtet.' };
  historySalt = crypto.randomBytes(16);
  historyKey = crypto.scryptSync(password, historySalt, 32);
  historyEntries = [];
  try { saveEncryptedHistory(); }
  catch (error) { historyKey.fill(0); historyKey = null; historySalt = null; return { error: `Der Verlauf konnte nicht gespeichert werden: ${error.message}` }; }
  sendHistoryState();
  return { ok: true, state: getHistoryState() };
}

function unlockHistory(password) {
  if (typeof password === 'string' && password.length > 1024) return { error: 'Das Passwort darf höchstens 1024 Zeichen lang sein.' };
  const filePath = historyFilePath();
  if (!fs.existsSync(filePath)) return { error: 'Richte zuerst ein Passwort für den Verlauf ein.' };
  let key;
  try {
    const envelope = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (envelope.version !== 1) throw new Error('Unsupported history format');
    const salt = Buffer.from(envelope.salt, 'base64');
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const data = Buffer.from(envelope.data, 'base64');
    key = crypto.scryptSync(String(password || ''), salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const entries = JSON.parse(plaintext);
    if (!Array.isArray(entries)) throw new Error('Invalid history contents');
    historyKey = key;
    historySalt = salt;
    historyEntries = entries.slice(0, 1000);
  } catch {
    if (key) key.fill(0);
    return { error: 'Passwort falsch oder der verschlüsselte Verlauf ist beschädigt.' };
  }
  sendHistoryState();
  return { ok: true, state: getHistoryState() };
}

function lockHistory() {
  if (historyKey) historyKey.fill(0);
  historyKey = null;
  historySalt = null;
  historyEntries = [];
  sendHistoryState();
  return { ok: true, state: getHistoryState() };
}

function clearHistory() {
  if (!historyKey) return { error: 'Entsperre zuerst den Verlauf.' };
  historyEntries = [];
  try { saveEncryptedHistory(); }
  catch (error) { return { error: `Der Verlauf konnte nicht geleert werden: ${error.message}` }; }
  sendHistoryState();
  return { ok: true, state: getHistoryState() };
}

function resetHistory() {
  if (historyKey) historyKey.fill(0);
  historyKey = null;
  historySalt = null;
  historyEntries = [];
  const filePath = historyFilePath();
  try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); }
  catch (error) { return { error: `Der verschlüsselte Verlauf konnte nicht gelöscht werden: ${error.message}` }; }
  sendHistoryState();
  return { ok: true, state: getHistoryState() };
}

function recordHistory(url, title = '') {
  if (!historyKey) return;
  try {
    const parsed = new URL(String(url || ''));
    if (!['http:', 'https:'].includes(parsed.protocol)) return;
    parsed.username = '';
    parsed.password = '';
    const safeUrl = parsed.toString();
    if (safeUrl.length > 4096) return;
    const visitedAt = Date.now();
    const label = String(title || parsed.hostname).slice(0, 300);
    const latest = historyEntries[0];
    if (latest && latest.url === safeUrl && visitedAt - latest.visitedAt < 15_000) {
      latest.title = label;
      latest.visitedAt = visitedAt;
    } else historyEntries.unshift({ url: safeUrl, title: label, visitedAt });
    historyEntries = historyEntries.slice(0, 1000);
    saveEncryptedHistory();
    sendHistoryState();
  } catch (error) { console.error('Browser history:', error); }
}

function updateHistoryTitle(url, title) {
  if (!historyKey || !url || !title) return;
  const latest = historyEntries.find(entry => entry.url === url);
  if (!latest || latest.title === title) return;
  latest.title = String(title).slice(0, 300);
  try { saveEncryptedHistory(); sendHistoryState(); }
  catch (error) { console.error('Browser history title:', error); }
}

function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  const contentX = railVisible ? railWidth : 0;
  const contentY = toolbarVisible
    ? (compactChrome ? 68 : chromeHeight)
    : (compactChrome ? 34 : 42);
  const panelInset = pagePanelWidth > 0 ? pagePanelWidth + 26 : 0;
  for (const { view, id, hasNavigated, htmlFullscreen } of tabs.values()) {
    view.setBounds(id === activeId && hasNavigated
      ? (htmlFullscreen
        ? { x: 0, y: 0, width, height }
        : { x: contentX, y: contentY, width: Math.max(0, width - contentX - panelInset), height: Math.max(0, height - contentY) })
      : { x: contentX, y: contentY, width: 0, height: 0 });
  }
  if (controlsView && !controlsView.webContents.isDestroyed()) {
    if (activeControlPanel) {
      win.contentView.removeChildView(controlsView);
      win.contentView.addChildView(controlsView);
      const panelWidth = activeControlPanel === 'appearance' ? 560 : 440;
      const top = toolbarVisible ? (compactChrome ? 76 : 92) : (compactChrome ? 42 : 50);
      controlsView.setBounds({ x: Math.max(0, width - panelWidth - 10), y: top, width: Math.min(panelWidth, width), height: Math.max(100, height - top - 8) });
    } else controlsView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
  }
}

function closeControlPanel() {
  if (!activeControlPanel) return;
  activeControlPanel = '';
  layout();
}

function toggleControlPanel(mode) {
  if (!win || !controlsView || !['adblock', 'appearance'].includes(mode)) return false;
  if (activeControlPanel === mode) { closeControlPanel(); return false; }
  activeControlPanel = mode;
  layout();
  if (controlsView.webContents.isLoadingMainFrame()) {
    controlsView.webContents.once('did-finish-load', () => controlsView.webContents.send('controls:mode', activeControlPanel));
  } else controlsView.webContents.send('controls:mode', activeControlPanel);
  return true;
}

function sanitizeAppearancePrefs(input = {}) {
  const themes = ['red', 'violet', 'cyan', 'ember'];
  const wallpapers = ['aurora', 'matrix', 'sunset', 'minimal'];
  return {
    theme: themes.includes(input.theme) ? input.theme : 'red',
    accent: typeof input.accent === 'string' && /^#[0-9a-f]{6}$/i.test(input.accent) ? input.accent : '',
    wallpaper: wallpapers.includes(input.wallpaper) ? input.wallpaper : 'aurora',
    wallpaperImage: typeof input.wallpaperImage === 'string' && input.wallpaperImage.length <= 1_500_000 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(input.wallpaperImage) ? input.wallpaperImage : '',
    wallpaperImageName: typeof input.wallpaperImageName === 'string' ? path.basename(input.wallpaperImageName).slice(0, 100) : '',
    roundness: Number.isFinite(Number(input.roundness)) ? Math.round(Math.min(24, Math.max(0, Number(input.roundness)))) : 14,
    glow: input.glow !== false,
    calmMotion: Boolean(input.calmMotion),
    compactChrome: Boolean(input.compactChrome),
    showSidebar: input.showSidebar !== false,
    showClock: Boolean(input.showClock),
    showShortcuts: input.showShortcuts !== false,
    showHomeCards: input.showHomeCards !== false
  };
}

function setFullscreen(enabled) {
  if (!win || win.isDestroyed()) return false;
  win.setFullScreen(Boolean(enabled));
  return win.isFullScreen();
}

function makeTab(url = null) {
  if (!activeProfile) return null;
  const id = String(nextId++);
  const view = new WebContentsView({
    webPreferences: {
      partition: 'persist:test-browser',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.contentView.addChildView(view);
  const record = { id, view, url: '', title: 'Neuer Tab', loading: Boolean(url), hasNavigated: false, htmlFullscreen: false, error: '' };
  tabs.set(id, record);
  view.webContents.setWindowOpenHandler(({ url: target }) => {
    if (popupProtection) {
      popupBlockedCount += 1;
      if (win && !win.isDestroyed()) win.webContents.send('browser:adblock-count', { total: adBlockedCount, popupBlocked: popupBlockedCount });
      return { action: 'deny' };
    }
    const newId = makeTab(target);
    activeId = newId;
    layout();
    sendState();
    return { action: 'deny' };
  });
  view.webContents.on('will-navigate', (event, target) => {
    if (!/^https?:/i.test(target)) event.preventDefault();
  });
  view.webContents.on('will-redirect', (event, target, _inPlace, isMainFrame) => {
    if (!redirectProtection || !isMainFrame) return;
    try {
      const host = new URL(target).hostname.toLowerCase();
      if (adAndTrackerHosts.some(domain => host === domain || host.endsWith(`.${domain}`))) {
        event.preventDefault();
        redirectBlockedCount += 1;
        if (win && !win.isDestroyed()) win.webContents.send('browser:adblock-count', { total: adBlockedCount, redirectBlocked: redirectBlockedCount });
      }
    } catch {}
  });
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    const mod = input.control || input.meta;
    if (key === 'f11') { event.preventDefault(); setFullscreen(!win.isFullScreen()); }
    else if (mod && key === 'l') { event.preventDefault(); win.webContents.send('browser:focus-address'); }
    else if (mod && key === 't') { event.preventDefault(); const next = makeTab(); activeId = next; layout(); sendState(); }
    else if (mod && key === 'w') { event.preventDefault(); closeTab(id); }
    else if (mod && key === 'r') { event.preventDefault(); view.webContents.reload(); }
    else if (input.alt && key === 'arrowleft' && view.webContents.canGoBack()) { event.preventDefault(); view.webContents.goBack(); }
    else if (input.alt && key === 'arrowright' && view.webContents.canGoForward()) { event.preventDefault(); view.webContents.goForward(); }
  });
  view.webContents.on('before-mouse-event', (_event, details) => {
    if (activeControlPanel && details.type === 'mouseDown') closeControlPanel();
  });
  view.webContents.on('did-start-loading', () => { record.loading = true; record.error = ''; sendState(); });
  view.webContents.on('dom-ready', () => applyYoutubeCosmetics(view));
  view.webContents.on('did-stop-loading', () => {
    record.loading = false;
    record.url = record.hasNavigated ? view.webContents.getURL() : '';
    applyYoutubeCosmetics(view);
    sendState();
  });
  view.webContents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    record.loading = false;
    record.error = description || 'Die Seite konnte nicht geladen werden.';
    record.url = failedUrl;
    record.title = 'Seite nicht erreichbar';
    record.hasNavigated = false;
    layout();
    sendState();
  });
  view.webContents.on('page-title-updated', (_event, title) => { record.title = title; updateHistoryTitle(view.webContents.getURL(), record.title); sendState(); });
  view.webContents.on('did-navigate', (_event, target) => { record.url = target; recordHistory(target, record.title); sendState(); });
  view.webContents.on('did-navigate-in-page', (_event, target) => { record.url = target; recordHistory(target, record.title); applyYoutubeCosmetics(view); sendState(); });
  view.webContents.on('enter-html-full-screen', () => {
    record.htmlFullscreen = true;
    if (activeControlPanel) closeControlPanel();
    else layout();
  });
  view.webContents.on('leave-html-full-screen', () => { record.htmlFullscreen = false; layout(); });
  if (url) {
    record.hasNavigated = true;
    view.webContents.loadURL(safeUrl(url)).catch(() => { record.loading = false; sendState(); });
  }
  return id;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    title: 'NOVA BETA',
    frame: false,
    fullscreen: true,
    autoHideMenuBar: true,
    backgroundColor: '#101114',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile('index.html');
  win.on('resize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  win.on('closed', () => { win = null; tabs.clear(); });
  controlsView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      partition: 'persist:test-browser',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.contentView.addChildView(controlsView);
  controlsView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
  controlsView.webContents.loadFile(path.join(__dirname, 'controls.html')).catch(error => console.error('Controls panel:', error));
  controlsView.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'Escape') { event.preventDefault(); closeControlPanel(); }
    else if (input.key === 'F11') { event.preventDefault(); closeControlPanel(); setFullscreen(!win.isFullScreen()); }
  });
  win.on('closed', () => { win = null; controlsView = null; activeControlPanel = ''; tabs.clear(); });
  win.webContents.once('did-finish-load', () => {
    if (activeProfile) {
      activeId = makeTab();
      layout();
    }
    sendState();
    notifyProfileState();
  });
}

ipcMain.handle('browser:navigate', (_event, { id, url }) => {
  closeControlPanel();
  const tab = tabs.get(String(id));
  if (tab) { tab.hasNavigated = true; layout(); tab.view.webContents.loadURL(safeUrl(url)).catch(() => {}); }
});
ipcMain.handle('vpn:state', (event) => isBrowserChromeSender(event) ? readVpnState() : { installed: false, configured: false, connected: false });
ipcMain.handle('vpn:open-external', (event, url) => {
  if (!isBrowserChromeSender(event)) return false;
  const allowed = new Set(['https://www.wireguard.com/install/', 'https://protonvpn.com/support/wireguard-configurations']);
  if (!allowed.has(String(url))) return false;
  shell.openExternal(url);
  return true;
});
ipcMain.handle('vpn:connect', async (event) => {
  if (!isBrowserChromeSender(event)) return { error: 'VPN-Steuerung ist nur in der Browseroberfläche verfügbar.' };
  const wireguardPath = findWireGuard();
  if (!wireguardPath) return { error: 'WireGuard für Windows wurde nicht gefunden. Installiere es zuerst über den offiziellen Link.' };
  try {
    const state = readVpnState();
    if (state.configured) {
      if (state.connected) return { ok: true };
      runElevated(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'sc.exe'), ['start', vpnServiceName]);
      return { ok: true };
    }
    const choice = await dialog.showOpenDialog(win, {
      title: 'WireGuard-Konfiguration auswählen',
      buttonLabel: 'Verbinden',
      properties: ['openFile'],
      filters: [{ name: 'WireGuard-Konfiguration', extensions: ['conf'] }]
    });
    if (choice.canceled || !choice.filePaths[0]) return { canceled: true };
    const config = fs.readFileSync(choice.filePaths[0]);
    const configError = validateWireGuardConfig(config);
    if (configError) return { error: configError };
    const tempDir = fs.mkdtempSync(path.join(app.getPath('temp'), 'test-browser-vpn-'));
    const tempConfig = path.join(tempDir, `${vpnTunnelName}.conf`);
    try {
      fs.writeFileSync(tempConfig, config, { mode: 0o600 });
      runElevated(wireguardPath, ['/installtunnelservice', tempConfig]);
    } finally {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }
    return { ok: true };
  } catch (error) {
    return { error: error.message || 'WireGuard konnte nicht gestartet werden.' };
  }
});
ipcMain.handle('vpn:disconnect', (event) => {
  if (!isBrowserChromeSender(event)) return { error: 'VPN-Steuerung ist nur in der Browseroberfläche verfügbar.' };
  const state = readVpnState();
  if (!state.installed || !state.configured || !state.connected) return { ok: true };
  try {
    runElevated(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'sc.exe'), ['stop', vpnServiceName]);
    return { ok: true };
  } catch (error) {
    return { error: error.message || 'Der VPN-Tunnel konnte nicht getrennt werden.' };
  }
});
ipcMain.handle('booster:state', (event) => isBrowserChromeSender(event) ? getGameBoosterState() : { enabled: false, highPerformanceAvailable: false });
ipcMain.handle('booster:activate', (event) => {
  if (!isBrowserChromeSender(event)) return { error: 'Spielemodus ist nur in der Browseroberfläche verfügbar.' };
  return activateGameBooster();
});
ipcMain.handle('booster:deactivate', (event) => {
  if (!isBrowserChromeSender(event)) return { error: 'Spielemodus ist nur in der Browseroberfläche verfügbar.' };
  return deactivateGameBooster();
});
ipcMain.handle('booster:open-settings', (event) => {
  if (!isBrowserChromeSender(event)) return false;
  shell.openExternal('ms-settings:gaming-gamemode');
  return true;
});
ipcMain.handle('performance:collect', async (event) => {
  if (!isBrowserChromeSender(event)) return { error: 'Leistungswerte sind nur in der Browseroberfläche verfügbar.' };
  try { return await collectPerformanceStats(); }
  catch { return { error: 'PC-Leistungswerte konnten nicht gelesen werden.' }; }
});
ipcMain.handle('browser:profile-get', event => isBrowserChromeSender(event) ? profileState() : { exists: false, loggedIn: false, profile: null });
ipcMain.handle('browser:profile-pick-image', async event => {
  if (!isBrowserChromeSender(event)) return { error: 'Profilbilder können nur in der Browseroberfläche ausgewählt werden.' };
  const choice = await dialog.showOpenDialog(win, {
    title: 'Profilbild auswählen', buttonLabel: 'Bild verwenden', properties: ['openFile'],
    filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
  });
  if (choice.canceled || !choice.filePaths[0]) return { canceled: true };
  try {
    const bytes = fs.readFileSync(choice.filePaths[0]);
    if (bytes.length > 2 * 1024 * 1024) return { error: 'Das Profilbild darf höchstens 2 MB groß sein.' };
    const mime = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'jpeg'
      : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png'
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : '';
    if (!mime) return { error: 'Wähle bitte ein gültiges PNG-, JPG- oder WebP-Bild aus.' };
    return { dataUrl: `data:image/${mime};base64,${bytes.toString('base64')}`, name: path.basename(choice.filePaths[0]).slice(0, 100) };
  } catch (error) { return { error: `Das Bild konnte nicht gelesen werden: ${error.message}` }; }
});
ipcMain.handle('browser:profile-create', (event, input = {}) => {
  if (!isBrowserChromeSender(event)) return { error: 'Profil kann nur in der Browseroberfläche erstellt werden.' };
  if (savedProfile) return { error: 'Ein Browserprofil ist bereits eingerichtet.' };
  const firstName = typeof input.firstName === 'string' ? input.firstName.trim().replace(/\s+/g, ' ').slice(0, 32) : '';
  const lastName = typeof input.lastName === 'string' ? input.lastName.trim().replace(/\s+/g, ' ').slice(0, 32) : '';
  const age = Number(input.age);
  const password = typeof input.password === 'string' ? input.password : '';
  const avatarDataUrl = normalizeProfileImage(input.avatarDataUrl);
  if (!firstName || !lastName) return { error: 'Vorname und Nachname werden benötigt.' };
  if (!Number.isInteger(age) || age < 1 || age > 120) return { error: 'Gib ein Alter zwischen 1 und 120 Jahren ein.' };
  if (password.length < 8 || password.length > 1024) return { error: 'Das Passwort muss mindestens 8 Zeichen haben.' };
  if (password !== input.passwordConfirm) return { error: 'Die beiden Passwörter stimmen nicht überein.' };
  if (!avatarDataUrl) return { error: 'Wähle zuerst ein Profilbild aus.' };
  const salt = crypto.randomBytes(16);
  const profile = {
    version: 2, firstName, lastName, age, avatarDataUrl,
    passwordSalt: salt.toString('base64'), passwordHash: crypto.scryptSync(password, salt, 64).toString('base64'),
    frameUnlocked: false, profileFrame: 'none', createdAt: Date.now()
  };
  try {
    saveBrowserProfile(profile);
  } catch (error) { return { error: `Das Profil konnte nicht gespeichert werden: ${error.message}` }; }
  savedProfile = profile;
  openProfileSession();
  return { ok: true, state: profileState() };
});
ipcMain.handle('browser:profile-login', (event, password) => {
  if (!isBrowserChromeSender(event)) return { error: 'Anmelden ist nur in der Browseroberfläche möglich.' };
  if (!savedProfile) return { error: 'Erstelle zuerst ein Profil.' };
  if (savedProfile.banned) return { error: 'Dieses lokale Profil wurde vom Owner gesperrt.' };
  if (activeProfile) return { ok: true, state: profileState() };
  const waitSeconds = Math.ceil((profileLoginLockUntil - Date.now()) / 1000);
  if (waitSeconds > 0) return { error: `Zu viele Fehlversuche. Versuche es in ${waitSeconds} Sekunden erneut.` };
  if (!passwordMatches(savedProfile, password)) {
    failedProfileLogins += 1;
    if (failedProfileLogins >= 5) {
      failedProfileLogins = 0;
      profileLoginLockUntil = Date.now() + 30_000;
      return { error: 'Zu viele Fehlversuche. Die Anmeldung ist 30 Sekunden gesperrt.' };
    }
    return { error: 'Das Passwort ist falsch.' };
  }
  failedProfileLogins = 0;
  profileLoginLockUntil = 0;
  openProfileSession();
  return { ok: true, state: profileState() };
});
ipcMain.handle('owner:authenticate', (event, password) => {
  if (!isBrowserChromeSender(event) || !savedProfile) return { error: 'Es ist kein lokales Profil vorhanden.' };
  if (!passwordMatches(savedProfile, password)) return { error: 'Das Profilpasswort ist falsch.' };
  return { ok: true, profile: publicProfile() };
});
ipcMain.handle('owner:set-local-ban', (event, input = {}) => {
  if (!isBrowserChromeSender(event) || !savedProfile) return { error: 'Es ist kein lokales Profil vorhanden.' };
  if (!passwordMatches(savedProfile, input.password)) return { error: 'Das Profilpasswort ist falsch.' };
  const next = { ...savedProfile, banned: Boolean(input.banned) };
  try { saveBrowserProfile(next); } catch (error) { return { error: `Die Änderung konnte nicht gespeichert werden: ${error.message}` }; }
  savedProfile = next;
  if (next.banned) logoutProfile();
  else notifyProfileState();
  return { ok: true, profile: publicProfile() };
});
ipcMain.handle('browser:profile-update', (event, input = {}) => {
  if (!isBrowserChromeSender(event) || !activeProfile || !savedProfile) return { error: 'Melde dich zuerst mit deinem Profil an.' };
  const firstName = typeof input.firstName === 'string' ? input.firstName.trim().replace(/\s+/g, ' ').slice(0, 32) : '';
  const lastName = typeof input.lastName === 'string' ? input.lastName.trim().replace(/\s+/g, ' ').slice(0, 32) : '';
  const age = Number(input.age);
  if (!firstName || !lastName) return { error: 'Vorname und Nachname werden benötigt.' };
  if (!Number.isInteger(age) || age < 1 || age > 120) return { error: 'Gib ein Alter zwischen 1 und 120 Jahren ein.' };
  const avatarDataUrl = input.avatarDataUrl ? normalizeProfileImage(input.avatarDataUrl) : savedProfile.avatarDataUrl;
  if (!avatarDataUrl) return { error: 'Wähle ein gültiges Profilbild aus.' };
  const next = { ...savedProfile, firstName, lastName, age, avatarDataUrl };
  const newPassword = typeof input.newPassword === 'string' ? input.newPassword : '';
  const newPasswordConfirm = typeof input.newPasswordConfirm === 'string' ? input.newPasswordConfirm : '';
  if (newPassword || newPasswordConfirm) {
    if (!newPassword) return { error: 'Gib das neue Passwort zweimal ein.' };
    if (!passwordMatches(savedProfile, input.currentPassword)) return { error: 'Das aktuelle Passwort ist falsch.' };
    if (newPassword.length < 8 || newPassword.length > 1024) return { error: 'Das neue Passwort muss mindestens 8 Zeichen haben.' };
    if (newPassword !== newPasswordConfirm) return { error: 'Die neuen Passwörter stimmen nicht überein.' };
    const salt = crypto.randomBytes(16);
    next.passwordSalt = salt.toString('base64');
    next.passwordHash = crypto.scryptSync(newPassword, salt, 64).toString('base64');
  }
  try { saveBrowserProfile(next); }
  catch (error) { return { error: `Die Änderungen konnten nicht gespeichert werden: ${error.message}` }; }
  savedProfile = next;
  activeProfile = next;
  notifyProfileState();
  return { ok: true, state: profileState() };
});
ipcMain.handle('browser:profile-logout', event => {
  if (!isBrowserChromeSender(event) || !activeProfile) return { error: 'Du bist bereits abgemeldet.' };
  return { ok: true, state: logoutProfile() };
});
ipcMain.handle('browser:profile-unlock-frame', event => {
  if (!isBrowserChromeSender(event) || !activeProfile || !savedProfile) return { error: 'Melde dich zuerst mit deinem Profil an.' };
  if (!savedProfile.frameUnlocked) {
    const next = { ...savedProfile, frameUnlocked: true };
    try { saveBrowserProfile(next); }
    catch (error) { return { error: `Der Profilrahmen konnte nicht freigeschaltet werden: ${error.message}` }; }
    savedProfile = next;
    activeProfile = next;
  }
  notifyProfileState();
  return { ok: true, state: profileState() };
});
ipcMain.handle('browser:profile-set-frame', (event, frame) => {
  if (!isBrowserChromeSender(event) || !activeProfile || !savedProfile) return { error: 'Melde dich zuerst mit deinem Profil an.' };
  if (!savedProfile.frameUnlocked || !['none', 'sakura-dragon'].includes(frame)) return { error: 'Dieser Profilrahmen ist nicht verfügbar.' };
  const next = { ...savedProfile, profileFrame: frame };
  try { saveBrowserProfile(next); }
  catch (error) { return { error: `Der Profilrahmen konnte nicht gespeichert werden: ${error.message}` }; }
  savedProfile = next;
  activeProfile = next;
  notifyProfileState();
  return { ok: true, state: profileState() };
});
ipcMain.handle('browser:new-tab', (_event, url) => {
  if (!activeProfile) return null;
  closeControlPanel();
  const id = makeTab(url || null);
  activeId = id; layout(); sendState();
  return id;
});
ipcMain.handle('browser:activate', (_event, id) => { closeControlPanel(); if (tabs.has(String(id))) { activeId = String(id); layout(); sendState(); } });
ipcMain.handle('browser:close', (_event, id) => {
  closeTab(id);
});
function closeTab(id) {
  const key = String(id), tab = tabs.get(key);
  if (!tab) return;
  win.contentView.removeChildView(tab.view);
  tab.view.webContents.close(); tabs.delete(key);
  if (activeId === key) activeId = [...tabs.keys()].at(-1) || makeTab();
  layout(); sendState();
}
ipcMain.handle('browser:back', (_event, id) => { const t = tabs.get(String(id)); if (t?.view.webContents.canGoBack()) t.view.webContents.goBack(); });
ipcMain.handle('browser:forward', (_event, id) => { const t = tabs.get(String(id)); if (t?.view.webContents.canGoForward()) t.view.webContents.goForward(); });
ipcMain.handle('browser:reload', (_event, id) => tabs.get(String(id))?.view.webContents.reload());
ipcMain.handle('browser:home', (_event, id) => {
  const tab = tabs.get(String(id));
  if (!tab) return;
  tab.view.webContents.stop();
  tab.hasNavigated = false; tab.loading = false; tab.url = ''; tab.title = 'Neuer Tab'; tab.error = '';
  layout(); sendState();
});
ipcMain.handle('browser:install-update', () => {
  if (!updater) return false;
  updater.quitAndInstall(false, true);
  return true;
});
ipcMain.handle('browser:update-state', () => currentUpdateStatus);
ipcMain.handle('browser:check-updates', async event => {
  if (!isBrowserChromeSender(event)) return { error: 'Updateprüfung ist nur in der Browseroberfläche verfügbar.' };
  if (!updater) return { error: 'Die Updateprüfung ist in dieser Version nicht verfügbar.' };
  if (['checking', 'downloading'].includes(currentUpdateStatus.state)) return { state: currentUpdateStatus.state, busy: true };
  return checkForUpdates();
});
ipcMain.handle('browser:fullscreen', () => setFullscreen(!win?.isFullScreen()));
ipcMain.handle('browser:window-close', (event) => {
  if (!isBrowserChromeSender(event) || !win || win.isDestroyed()) return false;
  win.close();
  return true;
});
ipcMain.handle('browser:window-minimize', (event) => {
  if (!isBrowserChromeSender(event) || !win || win.isDestroyed()) return false;
  win.minimize();
  return true;
});
ipcMain.handle('browser:window-maximize', (event) => {
  if (!isBrowserChromeSender(event) || !win || win.isDestroyed()) return false;
  if (win.isFullScreen()) {
    win.setFullScreen(false);
    win.maximize();
  } else if (win.isMaximized()) win.unmaximize();
  else win.maximize();
  return true;
});
ipcMain.handle('browser:control-panel', (_event, mode) => {
  if (!mode) { closeControlPanel(); return false; }
  return toggleControlPanel(mode);
});
ipcMain.handle('browser:active-url', () => tabs.get(activeId)?.view.webContents.getURL() || '');
ipcMain.handle('history:state', (event) => isBrowserChromeSender(event) ? getHistoryState() : { configured: false, unlocked: false, entries: [] });
ipcMain.handle('history:setup', (event, password) => isBrowserChromeSender(event) ? configureHistoryPassword(password) : { error: 'Verlauf ist nur in der Browseroberfläche verfügbar.' });
ipcMain.handle('history:unlock', (event, password) => isBrowserChromeSender(event) ? unlockHistory(password) : { error: 'Verlauf ist nur in der Browseroberfläche verfügbar.' });
ipcMain.handle('history:lock', (event) => isBrowserChromeSender(event) ? lockHistory() : { error: 'Verlauf ist nur in der Browseroberfläche verfügbar.' });
ipcMain.handle('history:clear', (event) => isBrowserChromeSender(event) ? clearHistory() : { error: 'Verlauf ist nur in der Browseroberfläche verfügbar.' });
ipcMain.handle('history:reset', (event) => isBrowserChromeSender(event) ? resetHistory() : { error: 'Verlauf ist nur in der Browseroberfläche verfügbar.' });
ipcMain.handle('browser:appearance-get', () => appearancePrefs);
ipcMain.handle('browser:appearance-pick-wallpaper', async (event) => {
  if (!isBrowserChromeSender(event)) return { error: 'Bildauswahl ist nur in der Browseroberfläche verfügbar.' };
  const choice = await dialog.showOpenDialog(win, {
    title: 'Eigenes Hintergrundbild auswählen',
    buttonLabel: 'Bild verwenden',
    properties: ['openFile'],
    filters: [{ name: 'Bilder', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]
  });
  if (choice.canceled || !choice.filePaths[0]) return { canceled: true };
  const filePath = choice.filePaths[0];
  const stat = fs.statSync(filePath);
  if (stat.size > 40 * 1024 * 1024) return { error: 'Das Bild ist zu groß. Bitte wähle ein Bild unter 40 MB.' };
  const source = nativeImage.createFromPath(filePath);
  if (source.isEmpty()) return { error: 'Dieses Bild konnte nicht geöffnet werden.' };
  const size = source.getSize();
  for (const [maxWidth, maxHeight, quality] of [[1920, 1200, 82], [1600, 1000, 76], [1280, 800, 70], [1024, 768, 64]]) {
    const scale = Math.min(1, maxWidth / size.width, maxHeight / size.height);
    const image = scale < 1 ? source.resize({ width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)), quality: 'good' }) : source;
    const encoded = image.toJPEG(quality).toString('base64');
    if (encoded.length <= 1_500_000) return { dataUrl: `data:image/jpeg;base64,${encoded}`, name: path.basename(filePath) };
  }
  return { error: 'Das Bild konnte nicht klein genug gespeichert werden. Bitte wähle ein kleineres Bild.' };
});
ipcMain.handle('browser:appearance-set', (_event, prefs) => {
  appearancePrefs = sanitizeAppearancePrefs(prefs);
  railVisible = appearancePrefs.showSidebar;
  compactChrome = appearancePrefs.compactChrome;
  layout();
  if (win && !win.isDestroyed()) win.webContents.send('browser:appearance-update', appearancePrefs);
  if (controlsView && !controlsView.webContents.isDestroyed()) controlsView.webContents.send('browser:appearance-update', appearancePrefs);
  return appearancePrefs;
});
ipcMain.handle('browser:appearance-layout', (_event, options = {}) => {
  railVisible = Boolean(options.railVisible);
  compactChrome = Boolean(options.compactChrome);
  layout();
  return { railVisible, compactChrome };
});
ipcMain.handle('browser:toolbar-visible', (event, visible) => {
  if (!win || event.sender !== win.webContents) return false;
  toolbarVisible = Boolean(visible);
  layout();
  return toolbarVisible;
});
ipcMain.handle('browser:page-panel-width', (event, width) => {
  if (!win || event.sender !== win.webContents) return false;
  pagePanelWidth = Number.isFinite(width) ? Math.min(480, Math.max(0, Math.round(width))) : 0;
  layout();
  return pagePanelWidth;
});
ipcMain.handle('browser:adblock-state', (_event, host = '') => ({ enabled: adBlockEnabled, blocked: adBlockedCount, blockedForSite: blockedBySite.get(String(host).toLowerCase()) || 0, siteProtected: !isExceptedSite(String(host).toLowerCase()), popupProtection, redirectProtection, youtubeAdBlocking, youtubeSponsoredBlocking, youtubeOverlayBlocking, popupBlocked: popupBlockedCount, redirectBlocked: redirectBlockedCount, ...filterState }));
ipcMain.handle('browser:adblock-settings-get', () => ({ enabled: adBlockEnabled, popupProtection, redirectProtection, youtubeAdBlocking, youtubeSponsoredBlocking, youtubeOverlayBlocking, siteExceptions: [...siteExceptions] }));
ipcMain.handle('browser:adblock-refresh', () => refreshFilterLists());
ipcMain.handle('browser:adblock-settings', (_event, settings = {}) => {
  const wasEnabled = adBlockEnabled;
  adBlockEnabled = Boolean(settings.enabled);
  popupProtection = Boolean(settings.popupProtection);
  redirectProtection = Boolean(settings.redirectProtection);
  youtubeAdBlocking = settings.youtubeAdBlocking !== false;
  youtubeSponsoredBlocking = settings.youtubeSponsoredBlocking !== false;
  youtubeOverlayBlocking = settings.youtubeOverlayBlocking !== false;
  siteExceptions = new Set(Array.isArray(settings.siteExceptions) ? settings.siteExceptions.filter(host => typeof host === 'string').map(host => host.toLowerCase()) : []);
  if (filterBlocker && adBlockSession && wasEnabled !== adBlockEnabled) {
    if (adBlockEnabled && !filterBlocker.isBlockingEnabled(adBlockSession)) filterBlocker.enableBlockingInSession(adBlockSession);
    else if (!adBlockEnabled && filterBlocker.isBlockingEnabled(adBlockSession)) filterBlocker.disableBlockingInSession(adBlockSession);
  }
  const nextSettings = { enabled: adBlockEnabled, blocked: adBlockedCount, popupProtection, redirectProtection, youtubeAdBlocking, youtubeSponsoredBlocking, youtubeOverlayBlocking, siteExceptions: [...siteExceptions] };
  for (const record of tabs.values()) applyYoutubeCosmetics(record.view);
  if (win && !win.isDestroyed()) win.webContents.send('browser:adblock-settings-update', nextSettings);
  return nextSettings;
});
ipcMain.handle('browser:site-protection', (_event, { host, enabled }) => {
  const safeHost = String(host || '').toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(safeHost)) return false;
  if (enabled) siteExceptions.delete(safeHost); else siteExceptions.add(safeHost);
  return true;
});

app.whenReady().then(() => {
  savedProfile = loadBrowserProfile();
  activeProfile = null;
  const ses = session.fromPartition('persist:test-browser');
  configureAdBlock(ses);
  // YouTube and other players need the standard Fullscreen API permission.
  // Keep all other website permissions denied (camera, microphone, location, etc.).
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen'));
  createWindow();
  configureUpdater();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  lockHistory();
  if (!boosterRestoreOnQuit) return;
  const result = deactivateGameBooster(true);
  if (result.error) console.warn('NOVA BETA game booster: power plan restore failed:', result.error);
});

