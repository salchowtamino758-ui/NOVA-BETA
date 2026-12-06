const $ = id => document.getElementById(id);
let mode = 'adblock';
let protectionPrefs = { enabled: true, popupProtection: true, redirectProtection: true, youtubeAdBlocking: true, youtubeSponsoredBlocking: true, youtubeOverlayBlocking: true, siteExceptions: [] };
let activeHost = '';
let appearancePrefs = { theme: 'red', accent: '', wallpaper: 'aurora', wallpaperImage: '', wallpaperImageName: '', roundness: 14, glow: true, calmMotion: false, compactChrome: false, showSidebar: true, showClock: false, showShortcuts: true, showHomeCards: true };
const themeColors = { red: '#ff4d5f', violet: '#a88bff', cyan: '#63ddd6', ember: '#ffa16b' };

function setMode(nextMode) {
  mode = nextMode === 'appearance' ? 'appearance' : 'adblock';
  document.body.dataset.mode = mode;
  $('panelHeading').textContent = mode === 'appearance' ? 'Designstudio' : 'Schutzstatus';
  $('adblockContent').hidden = mode !== 'adblock';
  $('appearanceContent').hidden = mode !== 'appearance';
  document.querySelectorAll('[data-mode-button]').forEach(button => button.classList.toggle('active', button.dataset.modeButton === mode));
  if (mode === 'adblock') refreshBlockState();
  else window.browserAPI.getAppearancePrefs().then(prefs => { appearancePrefs = { ...appearancePrefs, ...prefs }; renderAppearance(); });
}

function filterSummary(filter) {
  const titles = { loading: 'Filterlisten werden geladen', updating: 'Filterlisten werden aktualisiert', ready: 'Filterlisten aktiv', fallback: 'Basisfilter aktiv' };
  $('filterStateTitle').textContent = titles[filter.state] || 'Filterstatus unbekannt';
  const updated = filter.updatedAt ? ` · Stand ${new Date(filter.updatedAt).toLocaleDateString('de-DE')}` : '';
  $('filterStateDetail').textContent = filter.error || (filter.listCount ? `${filter.listCount} Filterlisten${updated}` : 'Lokale Grundregeln');
  $('filterStateLed').className = `filter-state-led ${filter.state || 'loading'}${protectionPrefs.enabled ? '' : ' paused'}`;
  $('filterRefreshButton').disabled = ['loading', 'updating'].includes(filter.state);
}

function renderBlockState(current) {
  protectionPrefs = {
    enabled: current.enabled,
    popupProtection: current.popupProtection,
    redirectProtection: current.redirectProtection,
    youtubeAdBlocking: current.youtubeAdBlocking !== false,
    youtubeSponsoredBlocking: current.youtubeSponsoredBlocking !== false,
    youtubeOverlayBlocking: current.youtubeOverlayBlocking !== false,
    siteExceptions: current.siteExceptions || protectionPrefs.siteExceptions || []
  };
  $('globalProtectionToggle').checked = protectionPrefs.enabled;
  $('popupProtectionToggle').checked = protectionPrefs.popupProtection;
  $('redirectProtectionToggle').checked = protectionPrefs.redirectProtection;
  $('youtubeAdBlockingToggle').checked = protectionPrefs.youtubeAdBlocking;
  $('youtubeSponsoredBlockingToggle').checked = protectionPrefs.youtubeSponsoredBlocking;
  $('youtubeOverlayBlockingToggle').checked = protectionPrefs.youtubeOverlayBlocking;
  $('activeSite').textContent = activeHost || 'Keine Website geöffnet';
  const siteProtected = Boolean(activeHost && current.siteProtected);
  $('siteProtectionToggle').checked = siteProtected;
  $('siteProtectionToggle').disabled = !activeHost;
  $('siteProtectionTitle').textContent = !activeHost ? 'Seitenschutz' : siteProtected ? 'Schutz für diese Seite aktiv' : 'Schutz für diese Seite pausiert';
  $('siteBlockedCount').textContent = String(current.blockedForSite || 0);
  $('totalBlockedCount').textContent = String(current.blocked || 0);
  $('protectionEvents').textContent = `${current.popupBlocked || 0} Pop-ups · ${current.redirectBlocked || 0} Weiterleitungen verhindert`;
  filterSummary(current);
}

async function refreshBlockState() {
  const url = await window.browserAPI.getActiveUrl();
  try { activeHost = url ? new URL(url).hostname.toLowerCase() : ''; } catch { activeHost = ''; }
  const current = await window.browserAPI.getAdBlockState(activeHost);
  const settings = await window.browserAPI.getAdBlockSettings();
  renderBlockState({ ...current, ...settings });
}

async function saveProtection(key, value) {
  protectionPrefs[key] = value;
  const current = await window.browserAPI.getAdBlockSettings();
  protectionPrefs.siteExceptions = current.siteExceptions || protectionPrefs.siteExceptions || [];
  await window.browserAPI.setAdBlockSettings(protectionPrefs);
  await refreshBlockState();
}

async function setSiteProtection(enabled) {
  if (!activeHost) return;
  const exceptions = new Set(protectionPrefs.siteExceptions || []);
  if (enabled) exceptions.delete(activeHost); else exceptions.add(activeHost);
  protectionPrefs.siteExceptions = [...exceptions];
  await window.browserAPI.setAdBlockSettings(protectionPrefs);
  await refreshBlockState();
}

function renderAppearance() {
  document.body.dataset.theme = appearancePrefs.theme;
  appearancePrefs.roundness = Number.isFinite(Number(appearancePrefs.roundness)) ? Math.max(0, Math.min(24, Math.round(Number(appearancePrefs.roundness)))) : 14;
  document.body.style.setProperty('--ui-roundness', `${appearancePrefs.roundness}px`);
  document.body.style.setProperty('--accent', appearancePrefs.accent || themeColors[appearancePrefs.theme]);
  if (appearancePrefs.accent) {
    const color = Number.parseInt(appearancePrefs.accent.slice(1), 16);
    document.body.style.setProperty('--accent-rgb', `${(color >> 16) & 255},${(color >> 8) & 255},${color & 255}`);
  } else document.body.style.removeProperty('--accent-rgb');
  $('customAccent').value = appearancePrefs.accent || themeColors[appearancePrefs.theme];
  $('accentPreview').style.background = appearancePrefs.accent || themeColors[appearancePrefs.theme];
  const themeNames = { red: 'Rot', violet: 'Neon Violett', cyan: 'Arctic Cyan', ember: 'Ember' };
  $('designPreviewTheme').textContent = appearancePrefs.accent ? 'Eigene Farbe' : (themeNames[appearancePrefs.theme] || 'Dein Design');
  const previewWallpaper = $('designPreviewWallpaper');
  previewWallpaper.hidden = !appearancePrefs.wallpaperImage;
  if (appearancePrefs.wallpaperImage) previewWallpaper.src = appearancePrefs.wallpaperImage;
  else previewWallpaper.removeAttribute('src');
  $('designPreview').classList.toggle('has-wallpaper-preview', Boolean(appearancePrefs.wallpaperImage));
  document.querySelectorAll('.theme-card').forEach(card => card.classList.toggle('active', card.dataset.theme === appearancePrefs.theme));
  document.querySelectorAll('.wallpaper-card').forEach(card => card.classList.toggle('active', !appearancePrefs.wallpaperImage && card.dataset.wallpaper === appearancePrefs.wallpaper));
  $('chooseWallpaper').classList.toggle('is-active', Boolean(appearancePrefs.wallpaperImage));
  $('removeWallpaper').hidden = !appearancePrefs.wallpaperImage;
  $('wallpaperImageStatus').textContent = appearancePrefs.wallpaperImage
    ? `Eigenes Bild: ${appearancePrefs.wallpaperImageName || 'Hintergrundbild'} · lokal gespeichert`
    : 'JPG, PNG oder WebP · wird nur auf diesem Gerät gespeichert';
  $('roundnessSlider').value = String(appearancePrefs.roundness);
  $('roundnessValue').textContent = `${appearancePrefs.roundness} px`;
  for (const [id, key] of [['toggleGlow','glow'],['toggleMotion','calmMotion'],['toggleCompact','compactChrome'],['toggleSidebar','showSidebar'],['toggleClock','showClock'],['toggleShortcuts','showShortcuts'],['toggleHomeCards','showHomeCards']]) {
    $(id).checked = Boolean(appearancePrefs[key]);
  }
}

async function saveAppearance(key, value) {
  appearancePrefs[key] = value;
  renderAppearance();
  appearancePrefs = await window.browserAPI.setAppearancePrefs(appearancePrefs);
  renderAppearance();
}

function renderUpdateSettings(status = { state: 'idle' }) {
  const title = $('updateSettingsTitle');
  const detail = $('updateSettingsDetail');
  const button = $('checkUpdatesButton');
  if (!title || !detail || !button) return;
  if (status.state === 'ready') {
    title.textContent = 'Update ist bereit';
    detail.textContent = `Version ${status.version || ''} wurde geladen. Jetzt neu starten und installieren.`;
    button.textContent = 'Jetzt neu starten';
    button.disabled = false;
  } else if (status.state === 'downloading') {
    title.textContent = 'Update wird geladen';
    detail.textContent = Number.isFinite(status.percent) ? `Download: ${status.percent}%` : 'Der Download läuft im Hintergrund.';
    button.textContent = 'Wird geladen …';
    button.disabled = true;
  } else if (status.state === 'checking') {
    title.textContent = 'Suche nach Updates';
    detail.textContent = 'Verbindung zu GitHub wird geprüft.';
    button.textContent = 'Suche läuft …';
    button.disabled = true;
  } else if (status.state === 'error') {
    title.textContent = 'Updateprüfung fehlgeschlagen';
    detail.textContent = status.message || 'Prüfe deine Internetverbindung und versuche es erneut.';
    button.textContent = 'Erneut suchen';
    button.disabled = false;
  } else if (status.state === 'current') {
    title.textContent = 'NOVA BETA ist aktuell';
    detail.textContent = 'Es wurde keine neuere Version gefunden.';
    button.textContent = 'Erneut suchen';
    button.disabled = false;
  } else {
    title.textContent = 'Nach Updates suchen';
    detail.textContent = 'Beim Start und regelmäßig wird nach neuen Versionen gesucht.';
    button.textContent = 'Jetzt suchen';
    button.disabled = false;
  }
}

window.browserAPI.onControlsMode(setMode);
window.browserAPI.onAdBlockFilterState(filter => filterSummary(filter));
window.browserAPI.onAdBlockCount(() => { if (mode === 'adblock') refreshBlockState(); });
window.browserAPI.onAdBlockSettingsUpdate(prefs => { protectionPrefs = { ...protectionPrefs, ...prefs }; if (mode === 'adblock') refreshBlockState(); });
window.browserAPI.onAppearanceUpdate(prefs => { appearancePrefs = { ...appearancePrefs, ...prefs }; renderAppearance(); });
window.browserAPI.onUpdateStatus(renderUpdateSettings);
window.browserAPI.getUpdateStatus().then(renderUpdateSettings);

$('closeControls').addEventListener('click', () => window.browserAPI.closeControlPanel());
document.querySelectorAll('[data-mode-button]').forEach(button => button.addEventListener('click', () => window.browserAPI.openControlPanel(button.dataset.modeButton)));
$('filterRefreshButton').addEventListener('click', () => window.browserAPI.refreshAdBlockFilters());
$('checkUpdatesButton').addEventListener('click', async () => {
  const current = await window.browserAPI.getUpdateStatus();
  if (current?.state === 'ready') {
    await window.browserAPI.installUpdate();
    return;
  }
  renderUpdateSettings({ state: 'checking' });
  const result = await window.browserAPI.checkForUpdates();
  if (result?.error) renderUpdateSettings({ state: 'error', message: result.error });
  else if (result?.state === 'ready') renderUpdateSettings(result);
  else if (result?.busy) renderUpdateSettings(await window.browserAPI.getUpdateStatus());
});
$('globalProtectionToggle').addEventListener('change', event => saveProtection('enabled', event.target.checked));
$('popupProtectionToggle').addEventListener('change', event => saveProtection('popupProtection', event.target.checked));
$('redirectProtectionToggle').addEventListener('change', event => saveProtection('redirectProtection', event.target.checked));
$('youtubeAdBlockingToggle').addEventListener('change', event => saveProtection('youtubeAdBlocking', event.target.checked));
$('youtubeSponsoredBlockingToggle').addEventListener('change', event => saveProtection('youtubeSponsoredBlocking', event.target.checked));
$('youtubeOverlayBlockingToggle').addEventListener('change', event => saveProtection('youtubeOverlayBlocking', event.target.checked));
$('siteProtectionToggle').addEventListener('change', event => setSiteProtection(event.target.checked));

document.querySelectorAll('.theme-card').forEach(card => card.addEventListener('click', () => {
  appearancePrefs.theme = card.dataset.theme;
  appearancePrefs.accent = '';
  saveAppearance('theme', card.dataset.theme);
}));
document.querySelectorAll('.wallpaper-card').forEach(card => card.addEventListener('click', () => {
  appearancePrefs.wallpaperImage = '';
  appearancePrefs.wallpaperImageName = '';
  saveAppearance('wallpaper', card.dataset.wallpaper);
}));
$('customAccent').addEventListener('input', event => saveAppearance('accent', event.target.value));
$('roundnessSlider').addEventListener('input', event => saveAppearance('roundness', Number(event.target.value)));
$('chooseWallpaper').addEventListener('click', async () => {
  $('wallpaperImageStatus').textContent = 'Bildauswahl wird geöffnet …';
  try {
    const result = await window.browserAPI.pickWallpaperImage();
    if (result?.canceled) { renderAppearance(); return; }
    if (result?.error) { $('wallpaperImageStatus').textContent = result.error; return; }
    appearancePrefs.wallpaperImage = result.dataUrl;
    appearancePrefs.wallpaperImageName = result.name;
    await saveAppearance('wallpaperImage', result.dataUrl);
  } catch { $('wallpaperImageStatus').textContent = 'Das Bild konnte nicht geladen werden.'; }
});
$('removeWallpaper').addEventListener('click', async () => {
  appearancePrefs.wallpaperImage = '';
  appearancePrefs.wallpaperImageName = '';
  await saveAppearance('wallpaperImage', '');
});
for (const [id, key] of [['toggleGlow','glow'],['toggleMotion','calmMotion'],['toggleCompact','compactChrome'],['toggleSidebar','showSidebar'],['toggleClock','showClock'],['toggleShortcuts','showShortcuts'],['toggleHomeCards','showHomeCards']]) {
  $(id).addEventListener('change', event => saveAppearance(key, event.target.checked));
}

refreshBlockState();
window.browserAPI.getAppearancePrefs().then(prefs => { appearancePrefs = { ...appearancePrefs, ...prefs }; renderAppearance(); });
