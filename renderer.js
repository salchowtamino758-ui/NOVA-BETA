const tabsRow = document.getElementById('tabsRow');
const address = document.getElementById('address');
const modPanel = document.getElementById('modPanel');
const bookmarkPanel = document.getElementById('bookmarkPanel');
const adblockPanel = document.getElementById('adblockPanel');
const vpnPanel = document.getElementById('vpnPanel');
const gameBoostPanel = document.getElementById('gameBoostPanel');
const gameStatsPanel = document.getElementById('gameStatsPanel');
const historyPanel = document.getElementById('historyPanel');
const sidebarAddPanel = document.getElementById('sidebarAddPanel');
const ownerPanel = document.getElementById('ownerPanel');
const profilePanel = document.getElementById('profilePanel');
const bookmarkList = document.getElementById('bookmarkList');
const updateButton = document.getElementById('updateButton');
const adblockToggle = document.getElementById('adblockToggle');
const adblockCount = document.getElementById('adblockCount');
let state = { tabs: [], activeId: null };
let adblockState = { enabled: true, blocked: 0, blockedForSite: 0, siteProtected: true, popupProtection: true, redirectProtection: true, popupBlocked: 0, redirectBlocked: 0, state: 'loading', listCount: 0, updatedAt: null, error: '' };
let protectionPrefs = readProtectionPrefs();
window.setTimeout(() => document.getElementById('novaIntro')?.classList.add('nova-intro-finished'), 1750);
function readProtectionPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem('test-browser-protection') || '{}');
    return { enabled: saved.enabled !== false, popupProtection: saved.popupProtection !== false, redirectProtection: saved.redirectProtection !== false, youtubeAdBlocking: saved.youtubeAdBlocking !== false, youtubeSponsoredBlocking: saved.youtubeSponsoredBlocking !== false, youtubeOverlayBlocking: saved.youtubeOverlayBlocking !== false, siteExceptions: Array.isArray(saved.siteExceptions) ? saved.siteExceptions : [] };
  } catch { return { enabled: true, popupProtection: true, redirectProtection: true, youtubeAdBlocking: true, youtubeSponsoredBlocking: true, youtubeOverlayBlocking: true, siteExceptions: [] }; }
}
function activeHost() {
  const active = state.tabs.find(tab => tab.id === state.activeId);
  try { return active?.url ? new URL(active.url).hostname.toLowerCase() : ''; } catch { return ''; }
}

function readBookmarks() {
  try { return JSON.parse(localStorage.getItem('test-browser-bookmarks') || '[]'); }
  catch { return []; }
}
function writeBookmarks(items) { localStorage.setItem('test-browser-bookmarks', JSON.stringify(items)); }
function closePagePanels() {
  modPanel.hidden = true; bookmarkPanel.hidden = true; adblockPanel.hidden = true; vpnPanel.hidden = true; gameBoostPanel.hidden = true; gameStatsPanel.hidden = true; historyPanel.hidden = true; sidebarAddPanel.hidden = true; ownerPanel.hidden = true; profilePanel.hidden = true;
  window.browserAPI.setPagePanelWidth(0);
}
function closePanels() {
  closePagePanels();
  window.browserAPI.closeControlPanel();
}
function togglePanel(panel) {
  const show = panel.hidden;
  closePanels();
  panel.hidden = !show;
  if (show) window.browserAPI.setPagePanelWidth(panel.classList.contains('owner-panel') ? 560 : panel.classList.contains('game-stats-panel') || panel.classList.contains('history-panel') ? 430 : 390);
}
function renderTabs() {
  tabsRow.replaceChildren();
  for (const tab of state.tabs) {
    const item = document.createElement('div');
    item.className = `tab ${tab.id === state.activeId ? 'active' : ''} ${tab.loading ? 'loading' : ''}`;
    item.title = tab.error ? `${tab.title}: ${tab.error}` : tab.title;
    const icon = document.createElement('span'); icon.className = 'tab-favicon'; icon.textContent = tab.loading ? '◌' : (tab.error ? '!' : '●');
    const title = document.createElement('span'); title.className = 'tab-title'; title.textContent = tab.title || 'Neuer Tab';
    const close = document.createElement('button'); close.className = 'tab-close'; close.textContent = '×'; close.title = 'Tab schließen (Ctrl+W)';
    close.addEventListener('click', event => { event.stopPropagation(); window.browserAPI.closeTab(tab.id); });
    item.append(icon, title, close);
    item.addEventListener('click', () => { closePanels(); window.browserAPI.activate(tab.id); });
    tabsRow.append(item);
  }
  const active = state.tabs.find(tab => tab.id === state.activeId);
  if (active) {
    if (document.activeElement !== address) address.value = active.url || '';
    document.getElementById('back').disabled = !active.canGoBack;
    document.getElementById('forward').disabled = !active.canGoForward;
    const saved = readBookmarks().some(item => item.url === active.url && active.url);
    const star = document.getElementById('bookmarkCurrent');
    star.classList.toggle('saved', saved); star.textContent = saved ? '★' : '☆';
  }
}
function renderBookmarks() {
  bookmarkList.replaceChildren();
  const items = readBookmarks();
  if (!items.length) {
    const empty = document.createElement('div'); empty.className = 'bookmark-empty'; empty.textContent = 'Noch keine Lesezeichen. Speichere eine Seite mit ☆ in der Adressleiste.';
    bookmarkList.append(empty); return;
  }
  for (const [index, item] of items.entries()) {
    const row = document.createElement('div'); row.className = 'bookmark-row';
    const open = document.createElement('button'); open.className = 'bookmark-open';
    const title = document.createElement('b'); title.textContent = item.title || item.url;
    const url = document.createElement('small'); url.textContent = item.url;
    open.append(title, url); open.addEventListener('click', () => { navigate(item.url); closePanels(); });
    const remove = document.createElement('button'); remove.className = 'bookmark-remove'; remove.textContent = '×'; remove.title = 'Lesezeichen entfernen';
    remove.addEventListener('click', () => { const next = readBookmarks(); next.splice(index, 1); writeBookmarks(next); renderBookmarks(); renderTabs(); });
    row.append(open, remove); bookmarkList.append(row);
  }
}
function renderHistory(history, notice = '') {
  const setup = document.getElementById('historySetup');
  const unlock = document.getElementById('historyUnlock');
  const content = document.getElementById('historyContent');
  const status = document.getElementById('historyStatus');
  const list = document.getElementById('historyList');
  setup.hidden = Boolean(history.configured);
  unlock.hidden = !history.configured || Boolean(history.unlocked);
  content.hidden = !history.unlocked;
  status.textContent = notice || (!history.configured ? 'Lege zuerst ein Passwort fest.' : !history.unlocked ? 'Der Verlauf ist gesperrt.' : '');
  status.className = `history-status${notice.startsWith('Fehler:') ? ' error' : notice && !notice.startsWith('Der Verlauf ist gesperrt') ? ' success' : ''}`;
  list.replaceChildren();
  if (!history.unlocked) return;
  const entries = Array.isArray(history.entries) ? history.entries : [];
  if (!entries.length) {
    const empty = document.createElement('div'); empty.className = 'history-empty';
    empty.textContent = 'Noch keine Einträge. Besuche Webseiten, während der Verlauf entsperrt ist.';
    list.append(empty); return;
  }
  for (const entry of entries) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'history-entry';
    const title = document.createElement('b'); title.textContent = entry.title || entry.url;
    const url = document.createElement('small'); url.textContent = entry.url;
    const time = document.createElement('small'); time.textContent = Number.isFinite(entry.visitedAt) ? new Date(entry.visitedAt).toLocaleString('de-DE') : '';
    button.append(title, url, time);
    button.addEventListener('click', () => { closePanels(); if (state.activeId) window.browserAPI.navigate(state.activeId, entry.url); });
    list.append(button);
  }
}
async function refreshHistoryPanel(notice = '') {
  try { renderHistory(await window.browserAPI.getHistoryState(), notice); }
  catch { renderHistory({ configured: false, unlocked: false, entries: [] }, 'Fehler: Der Verlauf konnte nicht geladen werden.'); }
}
function render() {
  renderTabs();
  renderBookmarks();
  const active = state.tabs.find(tab => tab.id === state.activeId);
  document.body.classList.toggle('is-loading', Boolean(active?.loading));
  const toast = document.getElementById('statusToast');
  toast.hidden = !active?.error;
  if (active?.error) toast.textContent = `Seite konnte nicht geladen werden · ${active.error}`;
  refreshAdBlockSite();
}
window.browserAPI.onState(next => { state = next; render(); });
window.browserAPI.onHistoryState(next => { if (!historyPanel.hidden) renderHistory(next); });
document.getElementById('historySetupForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = document.getElementById('historyNewPassword');
  const result = await window.browserAPI.setHistoryPassword(input.value);
  input.value = '';
  if (result.error) await refreshHistoryPanel(`Fehler: ${result.error}`);
  else renderHistory(result.state, 'Passwort festgelegt. Der Verlauf wird gespeichert, solange er entsperrt ist.');
});
document.getElementById('historyUnlockForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = document.getElementById('historyPassword');
  const result = await window.browserAPI.unlockHistory(input.value);
  input.value = '';
  if (result.error) await refreshHistoryPanel(`Fehler: ${result.error}`);
  else renderHistory(result.state, 'Verlauf entsperrt. Neue Seiten werden jetzt verschlüsselt gespeichert.');
});
document.getElementById('historyLockButton').addEventListener('click', async () => {
  const result = await window.browserAPI.lockHistory();
  renderHistory(result.state, 'Der Verlauf ist gesperrt.');
});
document.getElementById('historyClearButton').addEventListener('click', async () => {
  if (!window.confirm('Möchtest du den gesamten gespeicherten Verlauf löschen?')) return;
  const result = await window.browserAPI.clearHistory();
  if (result.error) await refreshHistoryPanel(`Fehler: ${result.error}`);
  else renderHistory(result.state, 'Verlauf gelöscht.');
});
document.getElementById('historyResetButton').addEventListener('click', async () => {
  if (!window.confirm('Das Passwort kann nicht wiederhergestellt werden. Möchtest du den verschlüsselten Verlauf endgültig löschen und ein neues Passwort festlegen?')) return;
  const result = await window.browserAPI.resetHistory();
  if (result.error) await refreshHistoryPanel(`Fehler: ${result.error}`);
  else renderHistory(result.state, 'Der verschlüsselte Verlauf wurde gelöscht. Lege ein neues Passwort fest.');
});
function showAddressToolbar() {
  document.body.classList.add('address-mode');
  window.browserAPI.setToolbarVisible(true).then(() => { address.focus(); address.select(); });
}
function hideAddressToolbar() {
  document.body.classList.remove('address-mode');
  address.blur();
  window.browserAPI.setToolbarVisible(true);
}
window.browserAPI.onFocusAddress(showAddressToolbar);
function renderUpdate(status) {
  if (status.state === 'ready') {
    updateButton.hidden = false; updateButton.disabled = false;
    updateButton.classList.add('update-ready');
    updateButton.textContent = 'Browser neu starten · Update installieren';
    updateButton.title = `Update ${status.version || ''} installieren und NOVA BETA neu starten`;
    updateButton.setAttribute('aria-label', updateButton.title);
  } else if (status.state === 'downloading') {
    updateButton.hidden = false; updateButton.disabled = true;
    updateButton.classList.remove('update-ready');
    updateButton.textContent = `Update wird geladen${Number.isFinite(status.percent) ? ` · ${status.percent}%` : ' …'}`;
    updateButton.title = 'Das Update wird im Hintergrund geladen';
    updateButton.setAttribute('aria-label', updateButton.title);
  } else {
    updateButton.hidden = true;
    updateButton.classList.remove('update-ready');
  }
}
window.browserAPI.onUpdateStatus(status => renderUpdate(status));
window.browserAPI.getUpdateStatus().then(renderUpdate);
updateButton.addEventListener('click', () => window.browserAPI.installUpdate());

function renderAdBlock(next) {
  adblockState = next;
  adblockToggle.classList.toggle('off', !next.enabled);
  adblockToggle.setAttribute('aria-pressed', String(next.enabled));
  adblockToggle.title = `Werbeblocker ${next.enabled ? 'an' : 'aus'} · ${next.blocked} Anfragen blockiert`;
  adblockCount.textContent = next.blocked > 99 ? '99+' : String(next.blocked);
  document.getElementById('adblockStatusTitle').textContent = `Werbeblocker ${next.enabled ? 'aktiv' : 'aus'}`;
  document.getElementById('adblockStatusDetail').textContent = next.enabled
    ? `${next.blocked} Werbe-/Tracker-Anfragen blockiert`
    : 'Schutz pausiert · zum Einschalten Schild wählen';
  document.getElementById('globalProtectionToggle').checked = Boolean(next.enabled);
  document.getElementById('popupProtectionToggle').checked = Boolean(next.popupProtection);
  document.getElementById('redirectProtectionToggle').checked = Boolean(next.redirectProtection);
  document.getElementById('youtubeAdBlockingToggle').checked = next.youtubeAdBlocking !== false;
  document.getElementById('youtubeSponsoredBlockingToggle').checked = next.youtubeSponsoredBlocking !== false;
  document.getElementById('youtubeOverlayBlockingToggle').checked = next.youtubeOverlayBlocking !== false;
  document.getElementById('siteBlockedCount').textContent = String(next.blockedForSite || 0);
  document.getElementById('totalBlockedCount').textContent = String(next.blocked || 0);
  document.getElementById('protectionEvents').textContent = `${next.popupBlocked || 0} Pop-ups · ${next.redirectBlocked || 0} Werbe-Weiterleitungen verhindert`;
  const filterTitles = { loading: 'Filterlisten werden geladen', updating: 'Filterlisten werden aktualisiert', ready: 'Filterlisten aktiv', fallback: 'Basisfilter aktiv' };
  document.getElementById('filterStateTitle').textContent = filterTitles[next.state] || 'Filterstatus unbekannt';
  const updatedLabel = next.updatedAt ? ` · Stand ${new Date(next.updatedAt).toLocaleDateString('de-DE')}` : '';
  const listLabel = next.listCount ? `${next.listCount} Filterlisten${updatedLabel}` : 'Einfache lokale Schutzregeln';
  document.getElementById('filterStateDetail').textContent = next.error || listLabel;
  document.getElementById('filterStateLed').className = `filter-state-led ${next.state || 'loading'}${next.enabled ? '' : ' paused'}`;
  document.getElementById('filterRefreshButton').disabled = next.state === 'loading' || next.state === 'updating';
  document.getElementById('youtubeFilterTitle').textContent = !next.enabled ? 'Werbeschutz pausiert' : (next.state === 'ready' ? 'YouTube-Filterregeln aktiv' : 'YouTube-Basisfilter aktiv');
  const host = activeHost();
  document.getElementById('adblockSiteHost').textContent = host || 'Keine Website geöffnet';
  document.getElementById('siteProtectionToggle').checked = Boolean(host && next.siteProtected);
  document.getElementById('siteProtectionToggle').disabled = !host;
  document.getElementById('adblockSiteStatus').textContent = host ? (next.siteProtected ? 'Schutz für diese Seite aktiv' : 'Schutz für diese Seite pausiert') : 'Öffne eine Website für Seitenschutz';
}
async function persistProtectionPrefs() {
  localStorage.setItem('test-browser-protection', JSON.stringify(protectionPrefs));
  await window.browserAPI.setAdBlockSettings(protectionPrefs);
  await refreshAdBlockSite();
}
async function refreshAdBlockSite() {
  const host = activeHost();
  const counts = await window.browserAPI.getAdBlockState(host);
  renderAdBlock({ ...adblockState, ...counts });
}
window.browserAPI.onAdBlockCount(counts => {
  if (typeof counts === 'number') renderAdBlock({ ...adblockState, blocked: counts });
  else renderAdBlock({ ...adblockState, blocked: counts.total ?? adblockState.blocked, blockedForSite: counts.siteHost === activeHost() ? counts.site : adblockState.blockedForSite, popupBlocked: counts.popupBlocked ?? adblockState.popupBlocked, redirectBlocked: counts.redirectBlocked ?? adblockState.redirectBlocked });
});
window.browserAPI.onAdBlockFilterState(filter => renderAdBlock({ ...adblockState, ...filter }));
window.browserAPI.setAdBlockSettings(protectionPrefs).then(refreshAdBlockSite);
adblockToggle.addEventListener('click', () => { closePagePanels(); window.browserAPI.openControlPanel('adblock'); });
document.getElementById('globalProtectionToggle').addEventListener('change', event => { protectionPrefs.enabled = event.target.checked; persistProtectionPrefs(); });
document.getElementById('popupProtectionToggle').addEventListener('change', event => { protectionPrefs.popupProtection = event.target.checked; persistProtectionPrefs(); });
document.getElementById('redirectProtectionToggle').addEventListener('change', event => { protectionPrefs.redirectProtection = event.target.checked; persistProtectionPrefs(); });
document.getElementById('youtubeAdBlockingToggle').addEventListener('change', event => { protectionPrefs.youtubeAdBlocking = event.target.checked; persistProtectionPrefs(); });
document.getElementById('youtubeSponsoredBlockingToggle').addEventListener('change', event => { protectionPrefs.youtubeSponsoredBlocking = event.target.checked; persistProtectionPrefs(); });
document.getElementById('youtubeOverlayBlockingToggle').addEventListener('change', event => { protectionPrefs.youtubeOverlayBlocking = event.target.checked; persistProtectionPrefs(); });
document.getElementById('siteProtectionToggle').addEventListener('change', event => {
  const host = activeHost(); if (!host) return;
  const exceptions = new Set(protectionPrefs.siteExceptions);
  if (event.target.checked) exceptions.delete(host); else exceptions.add(host);
  protectionPrefs.siteExceptions = [...exceptions];
  persistProtectionPrefs();
});
document.getElementById('fullscreenButton').addEventListener('click', () => window.browserAPI.toggleFullscreen());
document.getElementById('filterRefreshButton').addEventListener('click', () => window.browserAPI.refreshAdBlockFilters());

function navigate(value) {
  const typed = String(value || '').trim();
  hideAddressToolbar();
  if (typed.toLowerCase() === 'betax') { revealSakuraProfileFrame(); return; }
  if (state.activeId && typed) {
    closePanels();
    window.browserAPI.navigate(state.activeId, typed);
  }
}
async function revealSakuraProfileFrame() {
  closePanels();
  const result = await window.browserAPI.unlockProfileFrame();
  if (result?.error) {
    const toast = document.getElementById('statusToast');
    toast.hidden = false; toast.textContent = result.error;
    return;
  }
  renderProfileState(result.state);
  profilePanel.hidden = false;
  document.getElementById('profileFrameStatus').textContent = 'Sakura-Drache freigeschaltet. Tippe auf „Auswählen“, um den Rahmen anzulegen.';
  window.browserAPI.setPagePanelWidth(390);
}
document.getElementById('searchForm').addEventListener('submit', event => { event.preventDefault(); navigate(address.value); });
document.getElementById('heroSearch').addEventListener('submit', event => { event.preventDefault(); navigate(document.getElementById('heroAddress').value); });
document.getElementById('newTab').addEventListener('click', () => { closePanels(); window.browserAPI.newTab(); });
document.getElementById('windowClose').addEventListener('click', () => window.browserAPI.closeWindow());
document.getElementById('windowMinimize').addEventListener('click', () => window.browserAPI.minimizeWindow());
document.getElementById('windowMaximize').addEventListener('click', () => window.browserAPI.toggleMaximizeWindow());
document.getElementById('back').addEventListener('click', () => window.browserAPI.back(state.activeId));
document.getElementById('forward').addEventListener('click', () => window.browserAPI.forward(state.activeId));
document.getElementById('reload').addEventListener('click', () => window.browserAPI.reload(state.activeId));
document.getElementById('home').addEventListener('click', () => { closePanels(); window.browserAPI.home(state.activeId); });
document.getElementById('startButton').addEventListener('click', () => { closePanels(); window.browserAPI.home(state.activeId); });
document.querySelectorAll('.quick-links [data-url]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.url)));

document.getElementById('bookmarkCurrent').addEventListener('click', () => {
  const active = state.tabs.find(tab => tab.id === state.activeId);
  if (!active?.url) return;
  const items = readBookmarks();
  const index = items.findIndex(item => item.url === active.url);
  if (index >= 0) items.splice(index, 1);
  else items.unshift({ title: active.title || active.url, url: active.url });
  writeBookmarks(items); render();
});
document.getElementById('bookmarksButton').addEventListener('click', () => { renderBookmarks(); togglePanel(bookmarkPanel); });
document.getElementById('historyButton').addEventListener('click', async () => {
  const opening = historyPanel.hidden;
  togglePanel(historyPanel);
  if (opening) await refreshHistoryPanel();
});
for (const [id, url] of [['spotifyButton', 'https://open.spotify.com/'], ['whatsappButton', 'https://web.whatsapp.com/']]) { document.getElementById(id).addEventListener('click', () => window.browserAPI.newTab(url)); }
let ownerAuthorized = false;
document.getElementById('ownerButton').addEventListener('click', async () => {
  togglePanel(ownerPanel);
  if (!ownerPanel.hidden) {
    const state = await window.browserAPI.getProfile();
    const profile = state?.profile;
    document.getElementById('ownerProfileSummary').textContent = profile
      ? `${profile.name} · ${profile.banned ? 'auf diesem PC gesperrt' : 'lokales Profil aktiv'}`
      : 'Noch kein Profil erstellt.';
    document.getElementById('ownerBanButton').disabled = !ownerAuthorized || !profile || profile.banned;
    document.getElementById('ownerUnbanButton').disabled = !ownerAuthorized || !profile || !profile.banned;
  }
});
document.getElementById('gateOwnerButton').addEventListener('click', async () => {
  if (ownerPanel.hidden) {
    const state = await window.browserAPI.getProfile();
    document.getElementById('ownerProfileSummary').textContent = state?.profile
      ? `${state.profile.name} · ${state.profile.banned ? 'auf diesem PC gesperrt' : 'lokales Profil aktiv'}`
      : 'Noch kein Profil erstellt.';
    togglePanel(ownerPanel);
  } else closePanels();
});
document.getElementById('ownerUnlockForm').addEventListener('submit', async event => {
  event.preventDefault();
  const result = await window.browserAPI.authenticateOwner(document.getElementById('ownerPassword').value);
  ownerAuthorized = !result?.error;
  document.getElementById('ownerStatus').textContent = result?.error || 'Owner-Zugriff für dieses Gerät freigeschaltet.';
  document.getElementById('ownerProfileSummary').textContent = result?.profile
    ? `${result.profile.name} · ${result.profile.banned ? 'auf diesem PC gesperrt' : 'lokales Profil aktiv'}`
    : 'Noch kein Profil erstellt.';
  document.getElementById('ownerBanButton').disabled = !ownerAuthorized || !result?.profile || result.profile.banned;
  document.getElementById('ownerUnbanButton').disabled = !ownerAuthorized || !result?.profile || !result.profile.banned;
});
async function setLocalBan(banned) {
  if (!ownerAuthorized) return;
  const result = await window.browserAPI.setLocalProfileBan({ password: document.getElementById('ownerPassword').value, banned });
  if (result?.error) { document.getElementById('ownerStatus').textContent = result.error; return; }
  document.getElementById('ownerStatus').textContent = banned ? 'Profil auf diesem PC gesperrt.' : 'Profil auf diesem PC entsperrt.';
  document.getElementById('ownerProfileSummary').textContent = `${result.profile.name} · ${banned ? 'auf diesem PC gesperrt' : 'lokales Profil aktiv'}`;
  document.getElementById('ownerBanButton').disabled = banned;
  document.getElementById('ownerUnbanButton').disabled = !banned;
  if (banned) renderProfileState(await window.browserAPI.getProfile());
}
document.getElementById('ownerBanButton').addEventListener('click', () => setLocalBan(true));
document.getElementById('ownerUnbanButton').addEventListener('click', () => setLocalBan(false));

document.getElementById('addSidebarShortcut').addEventListener('click', () => {
  const active = state.tabs.find(tab => tab.id === state.activeId);
  document.getElementById('sidebarCurrentTabTitle').textContent = active?.url ? (active.title || 'Aktueller Tab') : 'Kein aktiver Website-Tab';
  document.getElementById('sidebarCurrentTabUrl').textContent = active?.url || 'Öffne zuerst eine Website.';
  document.getElementById('pinCurrentTab').disabled = !active?.url;
  document.getElementById('sidebarSiteStatus').textContent = '';
  togglePanel(sidebarAddPanel);
});
document.getElementById('pinCurrentTab').addEventListener('click', () => {
  const active = state.tabs.find(tab => tab.id === state.activeId);
  if (!active?.url) return;
  const title = active.title || new URL(active.url).hostname;
  if (addSidebarShortcut(title, active.url, 'tab')) document.getElementById('sidebarSiteStatus').textContent = 'Der aktuelle Tab ist jetzt in der Seitenleiste angeheftet.';
});
document.getElementById('sidebarSiteForm').addEventListener('submit', event => {
  event.preventDefault();
  const title = document.getElementById('sidebarSiteTitle').value.trim();
  const rawUrl = document.getElementById('sidebarSiteUrl').value.trim();
  const url = normalizeWebUrl(rawUrl);
  if (!url) { document.getElementById('sidebarSiteStatus').textContent = 'Gib eine gültige HTTP- oder HTTPS-Adresse ein.'; return; }
  if (!title) { document.getElementById('sidebarSiteStatus').textContent = 'Gib einen Namen für den Eintrag ein.'; return; }
  if (addSidebarShortcut(title, url, 'site')) {
    document.getElementById('sidebarSiteForm').reset();
    document.getElementById('sidebarSiteStatus').textContent = 'Website wurde zur Seitenleiste hinzugefügt.';
  }
});
document.getElementById('modsButton').addEventListener('click', () => { closePagePanels(); window.browserAPI.openControlPanel('appearance'); });
function toggleVpnPanel() {
  const opening = vpnPanel.hidden;
  togglePanel(vpnPanel);
  if (opening) refreshVpnState();
}
document.getElementById('vpnButton').addEventListener('click', toggleVpnPanel);
document.getElementById('vpnToolbarButton').addEventListener('click', toggleVpnPanel);
const gameBoostToggle = document.getElementById('gameBoostToggle');
document.getElementById('gameBoostButton').addEventListener('click', () => {
  const opening = gameBoostPanel.hidden;
  togglePanel(gameBoostPanel);
  if (opening) refreshGameBoosterState();
});
function renderGameBoosterState(state) {
  const led = document.getElementById('gameBoostLed');
  const title = document.getElementById('gameBoostTitle');
  const detail = document.getElementById('gameBoostDetail');
  led.className = `game-boost-led${state.enabled ? ' active' : state.error ? ' error' : ''}`;
  title.textContent = state.error ? 'Spielemodus nicht verfügbar' : state.enabled ? 'Spielemodus aktiv' : state.highPerformanceActive ? 'Höchstleistung ist bereits aktiv' : state.highPerformanceAvailable ? 'Spielemodus ist aus' : 'Höchstleistung fehlt';
  detail.textContent = state.error || (state.enabled ? `Windows-Energiesparplan: ${state.currentPlan}` : state.highPerformanceActive ? 'Windows nutzt diesen Energiesparplan bereits.' : `Aktueller Energiesparplan: ${state.currentPlan || 'Unbekannt'}`);
  gameBoostToggle.textContent = state.enabled ? 'Spielemodus ausschalten' : 'Spielemodus aktivieren';
  gameBoostToggle.disabled = Boolean(state.busy) || (!state.enabled && !state.highPerformanceAvailable);
  document.body.classList.toggle('game-boost', Boolean(state.enabled));
}
async function refreshGameBoosterState() {
  try { renderGameBoosterState(await window.browserAPI.getGameBoosterState()); }
  catch { renderGameBoosterState({ enabled: false, highPerformanceAvailable: false, currentPlan: 'Unbekannt', error: 'Status nicht verfügbar' }); }
}
gameBoostToggle.addEventListener('click', async () => {
  gameBoostToggle.disabled = true;
  document.getElementById('gameBoostTitle').textContent = 'Energiesparplan wird geändert …';
  try {
    const current = await window.browserAPI.getGameBoosterState();
    const result = current.enabled ? await window.browserAPI.deactivateGameBooster() : await window.browserAPI.activateGameBooster();
    if (result?.error) renderGameBoosterState({ ...current, error: result.error });
    else renderGameBoosterState(result.state || await window.browserAPI.getGameBoosterState());
  } catch { renderGameBoosterState({ enabled: false, highPerformanceAvailable: false, currentPlan: 'Unbekannt', error: 'Energiesparplan konnte nicht geändert werden' }); }
});
document.getElementById('openGameModeSettings').addEventListener('click', () => window.browserAPI.openGameModeSettings());
window.browserAPI.getGameBoosterState().then(renderGameBoosterState).catch(() => {});
let lastPerformanceStats = null;
let performanceRequestInFlight = false;
let selectedGamePid = localStorage.getItem('test-browser-selected-game-pid') || '';
function formatMemory(mb) { return Number.isFinite(mb) ? `${(mb / 1024).toFixed(1)} GB` : '--'; }
function renderPerformanceStats(stats) {
  lastPerformanceStats = stats;
  if (stats.error) {
    document.getElementById('currentGameName').textContent = 'Messwerte nicht verfügbar';
    document.getElementById('currentGameDetail').textContent = stats.error;
    return;
  }
  const cpu = document.getElementById('perfCpu');
  cpu.textContent = Number.isFinite(stats.cpuPercent) ? `${stats.cpuPercent}%` : '…';
  document.getElementById('perfCpuMeter').style.width = `${Math.max(0, Math.min(100, Number(stats.cpuPercent) || 0))}%`;
  document.getElementById('perfMemory').textContent = `${formatMemory(stats.memoryUsedMb)} / ${formatMemory(stats.memoryTotalMb)}`;
  document.getElementById('perfMemoryDetail').textContent = `${stats.memoryPercent}% belegt`;
  document.getElementById('perfMemoryMeter').style.width = `${Math.max(0, Math.min(100, Number(stats.memoryPercent) || 0))}%`;
  const gpu = stats.gpu || {};
  document.getElementById('perfGpu').textContent = Number.isFinite(gpu.utilization) ? `${gpu.utilization}%` : '--';
  document.getElementById('perfGpuDetail').textContent = Number.isFinite(gpu.temperatureC) ? `${gpu.temperatureC}°C · GPU-Temperatur` : 'GPU-Auslastung';
  document.getElementById('perfGpuMeter').style.width = `${Math.max(0, Math.min(100, Number(gpu.utilization) || 0))}%`;
  document.getElementById('perfVram').textContent = Number.isFinite(gpu.memoryUsedMb) && Number.isFinite(gpu.memoryTotalMb)
    ? `${(gpu.memoryUsedMb / 1024).toFixed(1)} / ${(gpu.memoryTotalMb / 1024).toFixed(1)} GB`
    : '--';
  document.getElementById('perfVramDetail').textContent = 'Grafikspeicher belegt / gesamt';
  const vramPercent = Number.isFinite(gpu.memoryUsedMb) && gpu.memoryTotalMb > 0 ? gpu.memoryUsedMb / gpu.memoryTotalMb * 100 : 0;
  document.getElementById('perfVramMeter').style.width = `${Math.max(0, Math.min(100, vramPercent))}%`;
  document.getElementById('perfGpuName').textContent = gpu.name || 'Grafikkartenname nicht verfügbar';
  const processes = Array.isArray(stats.processes) ? stats.processes : [];
  const picked = processes.find(process => String(process.pid) === selectedGamePid);
  const candidates = processes.filter(process => process.likelyGame);
  if (!picked && selectedGamePid && processes.length) {
    selectedGamePid = '';
    localStorage.removeItem('test-browser-selected-game-pid');
  }
  const current = picked || (!selectedGamePid && candidates.length === 1 ? candidates[0] : null);
  if (current && !picked) {
    selectedGamePid = String(current.pid);
    localStorage.setItem('test-browser-selected-game-pid', selectedGamePid);
  }
  document.getElementById('currentGameName').textContent = current ? (current.title || current.name) : 'Kein Spiel ausgewählt';
  document.getElementById('currentGameDetail').textContent = current
    ? `${current.name} · CPU ${Number.isFinite(current.cpuPercent) ? `${current.cpuPercent}%` : '…'} gesamt · RAM ${formatMemory(current.memoryMb)}`
    : 'Wähle ein laufendes Spielfenster aus der Liste.';
  const list = document.getElementById('gameProcessList');
  list.replaceChildren();
  if (!processes.length) {
    const empty = document.createElement('div'); empty.className = 'game-list-empty'; empty.textContent = 'Keine weiteren Fenster gefunden.'; list.append(empty); return;
  }
  for (const process of processes) {
    const row = document.createElement('div'); row.className = 'game-process-row';
    const copy = document.createElement('div'); copy.className = 'game-process-copy';
    const title = document.createElement('b'); title.textContent = process.title || process.name;
    const details = document.createElement('small');
    details.textContent = `${process.name}${process.likelyGame ? ' · Spielkandidat' : ''} · CPU ${Number.isFinite(process.cpuPercent) ? `${process.cpuPercent}%` : '…'} · RAM ${formatMemory(process.memoryMb)}`;
    copy.append(title, details);
    const pick = document.createElement('button'); pick.type = 'button'; pick.className = `game-process-pick${current && String(current.pid) === String(process.pid) ? ' active' : ''}`;
    pick.textContent = current && String(current.pid) === String(process.pid) ? 'Ausgewählt' : 'Als Spiel wählen';
    pick.addEventListener('click', () => {
      selectedGamePid = String(process.pid);
      localStorage.setItem('test-browser-selected-game-pid', selectedGamePid);
      if (lastPerformanceStats) renderPerformanceStats(lastPerformanceStats);
    });
    row.append(copy, pick); list.append(row);
  }
}
async function refreshGameStats() {
  if (performanceRequestInFlight) return;
  performanceRequestInFlight = true;
  try { renderPerformanceStats(await window.browserAPI.getPerformanceStats()); }
  catch { renderPerformanceStats({ error: 'PC-Leistungswerte konnten nicht gelesen werden.' }); }
  finally { performanceRequestInFlight = false; }
}
document.getElementById('gameStatsButton').addEventListener('click', () => {
  const opening = gameStatsPanel.hidden;
  togglePanel(gameStatsPanel);
  if (opening) refreshGameStats();
});
document.getElementById('refreshGameStats').addEventListener('click', refreshGameStats);
setInterval(() => { if (!gameStatsPanel.hidden) refreshGameStats(); }, 2500);
const vpnConnectButton = document.getElementById('vpnConnectButton');
const vpnDisconnectButton = document.getElementById('vpnDisconnectButton');
function renderVpnState(vpn) {
  const led = document.getElementById('vpnStateLed');
  const title = document.getElementById('vpnStateTitle');
  const detail = document.getElementById('vpnStateDetail');
  led.className = `vpn-state-led${vpn.connected ? ' connected' : vpn.error ? ' error' : ''}`;
  title.textContent = vpn.connected ? 'VPN ist verbunden' : vpn.configured ? 'VPN ist getrennt' : vpn.installed ? 'WireGuard bereit' : 'WireGuard nicht gefunden';
  detail.textContent = vpn.connected ? 'Der Windows-Tunnel ist aktiv.' : vpn.configured ? 'Deine WireGuard-Verbindung ist eingerichtet.' : vpn.installed ? 'Wähle die .conf-Datei deines VPN-Anbieters aus.' : 'Installiere zuerst WireGuard für Windows.';
  vpnConnectButton.textContent = vpn.configured ? (vpn.connected ? 'Verbunden' : 'VPN verbinden') : 'Konfiguration auswählen & verbinden';
  vpnConnectButton.disabled = vpn.connected || !vpn.installed;
  vpnDisconnectButton.hidden = !vpn.connected;
  vpnDisconnectButton.disabled = !vpn.connected;
  const quickButton = document.getElementById('vpnToolbarButton');
  quickButton.classList.toggle('connected', Boolean(vpn.connected));
  quickButton.title = vpn.connected ? 'VPN ist verbunden · VPN-Menü öffnen' : 'VPN-Verbindung öffnen';
  if (vpn.error) { title.textContent = vpn.error; led.classList.add('error'); }
}
async function refreshVpnState() {
  try { renderVpnState(await window.browserAPI.getVpnState()); }
  catch { renderVpnState({ installed: false, configured: false, connected: false, error: 'VPN-Status nicht verfügbar' }); }
}
async function runVpnAction(action) {
  vpnConnectButton.disabled = true;
  vpnDisconnectButton.disabled = true;
  document.getElementById('vpnStateTitle').textContent = action === 'connect' ? 'Verbinde …' : 'Trenne …';
  try {
    const result = action === 'connect' ? await window.browserAPI.connectVpn() : await window.browserAPI.disconnectVpn();
    if (result?.error) renderVpnState({ ...(await window.browserAPI.getVpnState()), error: result.error });
    else await refreshVpnState();
  } catch { renderVpnState({ installed: false, configured: false, connected: false, error: 'VPN-Aktion fehlgeschlagen' }); }
}
vpnConnectButton.addEventListener('click', () => runVpnAction('connect'));
vpnDisconnectButton.addEventListener('click', () => runVpnAction('disconnect'));
document.getElementById('vpnWireGuardLink').addEventListener('click', () => window.browserAPI.openExternal('https://www.wireguard.com/install/'));
document.getElementById('vpnConfigHelpLink').addEventListener('click', () => window.browserAPI.openExternal('https://protonvpn.com/support/wireguard-configurations'));
setInterval(() => { if (!vpnPanel.hidden) refreshVpnState(); }, 5000);
document.getElementById('themeToggle').addEventListener('click', () => { closePagePanels(); window.browserAPI.openControlPanel('appearance'); });
document.getElementById('editShortcuts').addEventListener('click', () => { closePagePanels(); window.browserAPI.openControlPanel('appearance'); });
const shortcutModal = document.getElementById('shortcutModal');
const shortcutForm = document.getElementById('shortcutForm');
function openShortcutDialog() {
  shortcutForm.reset();
  document.getElementById('shortcutDialogStatus').textContent = '';
  shortcutModal.hidden = false;
  document.getElementById('shortcutUrl').focus();
}
function closeShortcutDialog() {
  shortcutModal.hidden = true;
  document.getElementById('addShortcut').focus();
}
document.getElementById('addShortcut').addEventListener('click', openShortcutDialog);
document.getElementById('shortcutCancel').addEventListener('click', closeShortcutDialog);
document.getElementById('shortcutDialogClose').addEventListener('click', closeShortcutDialog);
shortcutModal.addEventListener('click', event => {
  if (event.target === shortcutModal) closeShortcutDialog();
});
shortcutForm.addEventListener('submit', event => {
  event.preventDefault();
  const status = document.getElementById('shortcutDialogStatus');
  const rawUrl = document.getElementById('shortcutUrl').value.trim();
  const url = normalizeWebUrl(rawUrl);
  if (!url) {
    status.textContent = 'Bitte gib eine gültige Webadresse ein, zum Beispiel beispiel.de.';
    document.getElementById('shortcutUrl').focus();
    return;
  }
  let shortcuts = [];
  try {
    const stored = JSON.parse(localStorage.getItem('test-browser-shortcuts') || '[]');
    if (Array.isArray(stored)) shortcuts = stored;
  } catch {}
  if (shortcuts.some(item => item && normalizeWebUrl(item.url || '') === url)) {
    status.textContent = 'Diese Webseite ist bereits bei deinen Schnellzugriffen.';
    return;
  }
  const parsed = new URL(url);
  const title = document.getElementById('shortcutName').value.trim() || parsed.hostname.replace(/^www\./i, '');
  shortcuts.push({ title: title.slice(0, 32), url });
  try {
    localStorage.setItem('test-browser-shortcuts', JSON.stringify(shortcuts));
  } catch {
    status.textContent = 'Der Schnellzugriff konnte nicht auf diesem Gerät gespeichert werden.';
    return;
  }
  renderShortcuts();
  closeShortcutDialog();
});
function renderShortcuts() {
  const container = document.querySelector('.quick-links');
  if (!container) return;
  for (const node of [...container.querySelectorAll('[data-custom="true"]')]) node.remove();
  let shortcuts = [];
  try {
    const stored = JSON.parse(localStorage.getItem('test-browser-shortcuts') || '[]');
    if (Array.isArray(stored)) shortcuts = stored;
  } catch {}
  const add = document.getElementById('addShortcut');
  for (const item of shortcuts) {
    if (!item || typeof item.url !== 'string') continue;
    const url = normalizeWebUrl(item.url);
    if (!url) continue;
    const label = typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 32) : new URL(url).hostname;
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.custom = 'true'; button.title = url;
    const icon = document.createElement('span'); icon.className = 'site-icon custom-icon'; icon.textContent = label.slice(0, 1).toUpperCase();
    const title = document.createElement('span'); title.textContent = label;
    const arrow = document.createElement('i'); arrow.textContent = '↗';
    button.append(icon, title, arrow); button.addEventListener('click', () => navigate(url));
    container.insertBefore(button, add);
  }
}
function normalizeWebUrl(value) {
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const parsed = new URL(candidate);
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.hostname.includes('.') ? parsed.href : '';
  } catch { return ''; }
}
function readSidebarShortcuts() {
  try {
    const stored = JSON.parse(localStorage.getItem('test-browser-sidebar-shortcuts') || '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter(item => item && typeof item.title === 'string' && typeof item.url === 'string' && normalizeWebUrl(item.url))
      .slice(0, 8).map(item => ({ title: item.title.trim().slice(0, 18) || 'Website', url: normalizeWebUrl(item.url), kind: item.kind === 'tab' ? 'tab' : 'site' }));
  } catch { return []; }
}
function addSidebarShortcut(title, url, kind) {
  const shortcuts = readSidebarShortcuts();
  const normalizedUrl = normalizeWebUrl(url);
  if (!normalizedUrl) return false;
  const existing = shortcuts.find(item => item.url === normalizedUrl);
  if (existing) {
    existing.title = String(title).trim().slice(0, 18) || existing.title;
    existing.kind = kind === 'tab' ? 'tab' : 'site';
  } else {
    if (shortcuts.length >= 8) { document.getElementById('sidebarSiteStatus').textContent = 'Die Seitenleiste kann höchstens 8 eigene Einträge enthalten.'; return false; }
    shortcuts.push({ title: String(title).trim().slice(0, 18) || 'Website', url: normalizedUrl, kind: kind === 'tab' ? 'tab' : 'site' });
  }
  localStorage.setItem('test-browser-sidebar-shortcuts', JSON.stringify(shortcuts));
  renderSidebarShortcuts();
  return true;
}
function renderSidebarShortcuts() {
  const container = document.getElementById('customSidebarLinks');
  container.replaceChildren();
  for (const [index, shortcut] of readSidebarShortcuts().entries()) {
    const button = document.createElement('button');
    button.className = `rail-button custom-sidebar-shortcut${shortcut.kind === 'tab' ? ' pinned-tab-shortcut' : ''}`;
    button.title = `${shortcut.title} · Rechtsklick zum Entfernen`;
    const icon = document.createElement('span'); icon.textContent = shortcut.title.slice(0, 1).toUpperCase();
    const label = document.createElement('small'); label.textContent = shortcut.title;
    button.append(icon, label);
    button.addEventListener('click', () => window.browserAPI.newTab(shortcut.url));
    button.addEventListener('contextmenu', event => {
      event.preventDefault();
      if (!window.confirm(`„${shortcut.title}“ aus der Seitenleiste entfernen?`)) return;
      const current = readSidebarShortcuts(); current.splice(index, 1);
      localStorage.setItem('test-browser-sidebar-shortcuts', JSON.stringify(current));
      renderSidebarShortcuts();
    });
    container.append(button);
  }
}
document.querySelectorAll('.close-panel').forEach(button => button.addEventListener('click', closePanels));
const validThemes = ['red', 'violet', 'cyan', 'ember'];
const validWallpapers = ['aurora', 'matrix', 'sunset', 'minimal'];
const hasRedDefault = localStorage.getItem('test-browser-red-default-v2') === '1';
let savedTheme = localStorage.getItem('test-browser-theme');
if (!hasRedDefault) {
  savedTheme = 'red';
  localStorage.setItem('test-browser-theme', savedTheme);
  localStorage.setItem('test-browser-red-default-v2', '1');
}
if (!validThemes.includes(savedTheme)) savedTheme = 'red';
function readDesignPrefs() {
  const defaults = { theme: savedTheme, accent: '', wallpaper: 'aurora', wallpaperImage: '', wallpaperImageName: '', roundness: 14, glow: true, calmMotion: false, compactChrome: false, showSidebar: true, showClock: false, showShortcuts: true, showHomeCards: true };
  try {
    const data = JSON.parse(localStorage.getItem('test-browser-design') || '{}');
    return {
      ...defaults,
      ...data,
      theme: validThemes.includes(data.theme) ? data.theme : savedTheme,
      wallpaper: validWallpapers.includes(data.wallpaper) ? data.wallpaper : 'aurora',
      roundness: Number.isFinite(Number(data.roundness)) ? Math.max(0, Math.min(24, Math.round(Number(data.roundness)))) : defaults.roundness,
      wallpaperImage: typeof data.wallpaperImage === 'string' && data.wallpaperImage.length <= 1_500_000 && data.wallpaperImage.startsWith('data:image/jpeg;base64,') ? data.wallpaperImage : '',
      wallpaperImageName: typeof data.wallpaperImageName === 'string' ? data.wallpaperImageName.slice(0, 100) : ''
    };
  } catch { return defaults; }
}
let designPrefs = readDesignPrefs();
function saveDesignPrefs() {
  localStorage.setItem('test-browser-design', JSON.stringify(designPrefs));
  localStorage.setItem('test-browser-theme', designPrefs.theme);
  applyDesignPrefs();
}
function applyDesignPrefs(syncMain = true) {
  document.body.dataset.theme = designPrefs.theme;
  document.body.dataset.wallpaper = designPrefs.wallpaper;
  const wallpaperImage = document.getElementById('customWallpaperImage');
  wallpaperImage.hidden = !designPrefs.wallpaperImage;
  if (designPrefs.wallpaperImage) wallpaperImage.src = designPrefs.wallpaperImage;
  else wallpaperImage.removeAttribute('src');
  const wallpaperPreview = document.getElementById('customWallpaperPreview');
  const wallpaperPreviewImage = document.getElementById('customWallpaperPreviewImage');
  wallpaperPreview.hidden = !designPrefs.wallpaperImage;
  if (designPrefs.wallpaperImage) {
    wallpaperPreviewImage.src = designPrefs.wallpaperImage;
    document.getElementById('customWallpaperPreviewName').textContent = designPrefs.wallpaperImageName || 'Hintergrundbild';
  } else wallpaperPreviewImage.removeAttribute('src');
  document.body.classList.toggle('has-custom-wallpaper', Boolean(designPrefs.wallpaperImage));
  document.body.classList.toggle('no-glow', !designPrefs.glow);
  document.body.classList.toggle('quiet-motion', designPrefs.calmMotion);
  document.body.classList.toggle('compact-chrome', designPrefs.compactChrome);
  document.body.classList.toggle('rail-hidden', !designPrefs.showSidebar);
  document.body.classList.toggle('hide-shortcuts', !designPrefs.showShortcuts);
  document.body.classList.toggle('hide-home-cards', !designPrefs.showHomeCards);
  document.body.style.setProperty('--ui-roundness', `${designPrefs.roundness}px`);
  document.getElementById('homeClock').hidden = !designPrefs.showClock;
  document.getElementById('customAccent').value = designPrefs.accent || themeColors[designPrefs.theme];
  document.getElementById('accentPreview').style.background = designPrefs.accent || themeColors[designPrefs.theme];
  if (designPrefs.accent) {
    const hex = designPrefs.accent.replace('#', '');
    const color = Number.parseInt(hex, 16);
    document.body.style.setProperty('--accent', designPrefs.accent);
    document.body.style.setProperty('--accent-rgb', `${(color >> 16) & 255},${(color >> 8) & 255},${color & 255}`);
  } else {
    document.body.style.removeProperty('--accent');
    document.body.style.removeProperty('--accent-rgb');
  }
  document.querySelectorAll('.theme-card').forEach(card => card.classList.toggle('active', card.dataset.theme === designPrefs.theme));
  document.querySelectorAll('.wallpaper-card').forEach(card => card.classList.toggle('active', !designPrefs.wallpaperImage && card.dataset.wallpaper === designPrefs.wallpaper));
  const wallpaperButton = document.getElementById('chooseWallpaper');
  wallpaperButton.classList.toggle('is-active', Boolean(designPrefs.wallpaperImage));
  document.getElementById('removeWallpaper').hidden = !designPrefs.wallpaperImage;
  document.getElementById('wallpaperImageStatus').textContent = designPrefs.wallpaperImage
    ? `Eigenes Bild: ${designPrefs.wallpaperImageName || 'Hintergrundbild'} · lokal gespeichert`
    : 'JPG, PNG oder WebP · wird nur auf diesem Gerät gespeichert';
  document.getElementById('uiRoundnessSlider').value = String(designPrefs.roundness);
  document.getElementById('uiRoundnessValue').textContent = `${designPrefs.roundness} px`;
  for (const [id, key] of [['toggleGlow','glow'],['toggleMotion','calmMotion'],['toggleCompact','compactChrome'],['toggleSidebar','showSidebar'],['toggleClock','showClock'],['toggleShortcuts','showShortcuts'],['toggleHomeCards','showHomeCards']]) {
    document.getElementById(id).checked = Boolean(designPrefs[key]);
  }
  if (syncMain) window.browserAPI.setAppearancePrefs(designPrefs);
}
const themeColors = { red: '#ff4d5f', violet: '#a88bff', cyan: '#63ddd6', ember: '#ffa16b' };
document.querySelectorAll('.theme-card').forEach(card => card.addEventListener('click', () => {
  designPrefs.theme = card.dataset.theme;
  designPrefs.accent = '';
  saveDesignPrefs();
}));
document.querySelectorAll('.wallpaper-card').forEach(card => card.addEventListener('click', () => {
  designPrefs.wallpaper = card.dataset.wallpaper;
  designPrefs.wallpaperImage = '';
  designPrefs.wallpaperImageName = '';
  saveDesignPrefs();
}));
document.getElementById('chooseWallpaper').addEventListener('click', async () => {
  const status = document.getElementById('wallpaperImageStatus');
  status.textContent = 'Bildauswahl wird geöffnet …';
  try {
    const result = await window.browserAPI.pickWallpaperImage();
    if (result?.canceled) { applyDesignPrefs(false); return; }
    if (result?.error) { status.textContent = result.error; return; }
    designPrefs.wallpaperImage = result.dataUrl;
    designPrefs.wallpaperImageName = result.name;
    saveDesignPrefs();
  } catch {
    status.textContent = 'Das Bild konnte nicht geladen werden.';
  }
});
document.getElementById('removeWallpaper').addEventListener('click', () => {
  designPrefs.wallpaperImage = '';
  designPrefs.wallpaperImageName = '';
  saveDesignPrefs();
});
document.getElementById('customAccent').addEventListener('input', event => {
  designPrefs.accent = event.target.value;
  saveDesignPrefs();
});
document.getElementById('uiRoundnessSlider').addEventListener('input', event => {
  designPrefs.roundness = Math.max(0, Math.min(24, Math.round(Number(event.target.value))));
  saveDesignPrefs();
});
for (const [id, key] of [['toggleGlow','glow'],['toggleMotion','calmMotion'],['toggleCompact','compactChrome'],['toggleSidebar','showSidebar'],['toggleClock','showClock'],['toggleShortcuts','showShortcuts'],['toggleHomeCards','showHomeCards']]) {
  document.getElementById(id).addEventListener('change', event => {
    designPrefs[key] = event.target.checked;
    saveDesignPrefs();
  });
}
function updateHomeClock() {
  const now = new Date();
  document.getElementById('clockTime').textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('clockDate').textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}
updateHomeClock();
setInterval(updateHomeClock, 30_000);
window.browserAPI.onAppearanceUpdate(prefs => {
  designPrefs = { ...designPrefs, ...prefs };
  localStorage.setItem('test-browser-design', JSON.stringify(designPrefs));
  localStorage.setItem('test-browser-theme', designPrefs.theme);
  applyDesignPrefs(false);
});
window.browserAPI.onAdBlockSettingsUpdate(prefs => {
  protectionPrefs = { ...protectionPrefs, ...prefs };
  localStorage.setItem('test-browser-protection', JSON.stringify(protectionPrefs));
  refreshAdBlockSite();
});
let browserProfileState = { exists: false, loggedIn: false, profile: null };
let setupAvatarDataUrl = '';
let editAvatarDataUrl = '';
function profileInitials(profile) {
  return `${profile?.firstName?.[0] || ''}${profile?.lastName?.[0] || ''}`.toUpperCase() || 'TB';
}
function setProfileVisual(containerId, imageId, initialsId, profile, imageOverride = '') {
  const container = document.getElementById(containerId);
  const image = document.getElementById(imageId);
  const initials = document.getElementById(initialsId);
  if (!container || !image || !initials) return;
  const src = imageOverride || profile?.avatarDataUrl || '';
  image.hidden = !src;
  if (src) image.src = src; else image.removeAttribute('src');
  initials.hidden = Boolean(src);
  initials.textContent = profileInitials(profile);
  container.classList.toggle('sakura-dragon-frame', profile?.profileFrame === 'sakura-dragon');
}
function renderProfileState(nextState) {
  browserProfileState = nextState && typeof nextState === 'object'
    ? { exists: Boolean(nextState.exists), loggedIn: Boolean(nextState.loggedIn), profile: nextState.profile || null }
    : { exists: false, loggedIn: false, profile: null };
  const { exists, loggedIn, profile } = browserProfileState;
  const gate = document.getElementById('profileGate');
  gate.hidden = loggedIn;
  document.body.classList.toggle('profile-required', !loggedIn);
  document.getElementById('profileCreateForm').hidden = exists;
  document.getElementById('profileLoginForm').hidden = !exists;
  document.getElementById('chooseSetupProfilePicture').hidden = exists;
  document.getElementById('profileHeading').textContent = exists ? `Willkommen zurück, ${profile?.firstName || ''}` : 'Erstelle dein Browserprofil';
  document.getElementById('profileGateCopy').textContent = exists
    ? `${profile?.name || 'Dein Profil'} ist auf diesem PC gespeichert. Melde dich mit deinem Profilpasswort an.`
    : 'Richte dein lokales Profil ein. Name, Alter, Passwort und Profilbild werden nur auf diesem PC gespeichert.';
  setProfileVisual('profileAvatar', 'profileAvatarImage', 'profileAvatarInitials', profile);
  setProfileVisual('profileSetupAvatar', 'profileSetupImage', 'profileSetupInitials', profile, exists ? '' : setupAvatarDataUrl);
  if (profile) {
    document.getElementById('profileAvatar').title = `Profil: ${profile.name}`;
    document.getElementById('profileEditorName').textContent = profile.name;
    document.getElementById('profileFrameSection').hidden = !profile.frameUnlocked;
    const selected = profile.profileFrame === 'sakura-dragon';
    document.getElementById('sakuraDragonOption').classList.toggle('selected', selected);
    document.getElementById('sakuraDragonOption').setAttribute('aria-pressed', String(selected));
    document.getElementById('profileFrameSelectionLabel').textContent = selected ? 'Ausgewählt' : 'Auswählen';
  } else {
    document.getElementById('profileAvatar').title = 'Profil öffnen';
    document.getElementById('profileFrameSection').hidden = true;
  }
  if (!loggedIn) profilePanel.hidden = true;
  if (loggedIn) document.getElementById('profileStatus').textContent = '';
}
function populateProfileEditor() {
  const profile = browserProfileState.profile;
  if (!profile) return;
  document.getElementById('editFirstName').value = profile.firstName;
  document.getElementById('editLastName').value = profile.lastName;
  document.getElementById('editAge').value = String(profile.age);
  document.getElementById('editCurrentPassword').value = '';
  document.getElementById('editNewPassword').value = '';
  document.getElementById('editConfirmPassword').value = '';
  document.getElementById('profileEditStatus').textContent = '';
  editAvatarDataUrl = '';
  setProfileVisual('profileEditorAvatar', 'profileEditorImage', 'profileEditorInitials', profile);
}
async function chooseProfilePicture() {
  const result = await window.browserAPI.pickProfileImage();
  if (result?.canceled) return null;
  if (result?.error) throw new Error(result.error);
  if (!result?.dataUrl) throw new Error('Es wurde kein Bild ausgewählt.');
  return result.dataUrl;
}
window.browserAPI.onProfileState(renderProfileState);
document.getElementById('chooseSetupProfilePicture').addEventListener('click', async () => {
  const status = document.getElementById('profileStatus');
  try {
    const image = await chooseProfilePicture();
    if (!image) return;
    setupAvatarDataUrl = image;
    setProfileVisual('profileSetupAvatar', 'profileSetupImage', 'profileSetupInitials', null, image);
    status.textContent = 'Profilbild ausgewählt.';
  } catch (error) { status.textContent = error.message; }
});
document.getElementById('profileCreateForm').addEventListener('submit', async event => {
  event.preventDefault();
  const status = document.getElementById('profileStatus');
  const password = document.getElementById('createPassword').value;
  const passwordConfirm = document.getElementById('createPasswordConfirm').value;
  if (!setupAvatarDataUrl) { status.textContent = 'Wähle zuerst ein Profilbild aus.'; return; }
  if (password !== passwordConfirm) { status.textContent = 'Die beiden Passwörter stimmen nicht überein.'; return; }
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  submit.disabled = true; status.textContent = 'Profil wird sicher gespeichert …';
  try {
    const result = await window.browserAPI.createProfile({
      firstName: document.getElementById('createFirstName').value,
      lastName: document.getElementById('createLastName').value,
      age: document.getElementById('createAge').value,
      password, passwordConfirm, avatarDataUrl: setupAvatarDataUrl
    });
    if (result?.error) { status.textContent = result.error; return; }
    event.currentTarget.reset();
    document.getElementById('createPasswordConfirm').value = '';
    setupAvatarDataUrl = '';
    renderProfileState(result.state);
  } catch { status.textContent = 'Das Profil konnte nicht erstellt werden.'; }
  finally { submit.disabled = false; }
});
document.getElementById('profileLoginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = document.getElementById('loginProfilePassword');
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  const status = document.getElementById('profileStatus');
  submit.disabled = true; status.textContent = 'Anmeldung wird geprüft …';
  try {
    const result = await window.browserAPI.loginProfile(input.value);
    input.value = '';
    if (result?.error) {
      status.textContent = result.error;
      const card = document.querySelector('.profile-card');
      card.classList.remove('login-error');
      void card.offsetWidth;
      card.classList.add('login-error');
      return;
    }
    renderProfileState(result.state);
  } catch { status.textContent = 'Die Anmeldung ist fehlgeschlagen.'; }
  finally { submit.disabled = false; }
});
document.querySelectorAll('.password-reveal').forEach(button => button.addEventListener('click', () => {
  const input = document.getElementById(button.dataset.passwordTarget);
  if (!input) return;
  const revealing = input.type === 'password';
  input.type = revealing ? 'text' : 'password';
  button.textContent = revealing ? 'Verbergen' : 'Anzeigen';
  button.setAttribute('aria-pressed', String(revealing));
  button.setAttribute('aria-label', revealing ? 'Passwort verbergen' : 'Passwort anzeigen');
}));
function renderPasswordStrength() {
  const input = document.getElementById('createPassword');
  const meter = document.getElementById('passwordStrength');
  const label = document.getElementById('passwordStrengthText');
  if (!input || !meter || !label) return;
  const value = input.value;
  const checks = [
    value.length >= 8,
    value.length >= 12,
    /[a-z]/.test(value) && /[A-Z]/.test(value),
    /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value)
  ];
  const score = value ? checks.filter(Boolean).length : 0;
  meter.dataset.strength = String(score);
  label.textContent = !value ? 'Verwende mindestens 8 Zeichen.'
    : score <= 1 ? 'Schwach · länger und abwechslungsreicher wählen.'
      : score === 2 ? 'Mittel · ergänze Großbuchstaben, Zahlen oder Zeichen.'
        : score === 3 ? 'Gut · ein längeres Passwort ist noch sicherer.'
          : 'Starkes Passwort.';
}
document.getElementById('createPassword').addEventListener('input', renderPasswordStrength);
document.getElementById('profileAvatar').addEventListener('click', () => {
  if (!browserProfileState.loggedIn) return;
  populateProfileEditor();
  togglePanel(profilePanel);
});
document.getElementById('editProfilePictureButton').addEventListener('click', async () => {
  try {
    const image = await chooseProfilePicture();
    if (!image) return;
    editAvatarDataUrl = image;
    setProfileVisual('profileEditorAvatar', 'profileEditorImage', 'profileEditorInitials', browserProfileState.profile, image);
  } catch (error) { document.getElementById('profileEditStatus').textContent = error.message; }
});
document.getElementById('profileEditForm').addEventListener('submit', async event => {
  event.preventDefault();
  const status = document.getElementById('profileEditStatus');
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  submit.disabled = true; status.textContent = 'Änderungen werden gespeichert …';
  try {
    const result = await window.browserAPI.updateProfile({
      firstName: document.getElementById('editFirstName').value,
      lastName: document.getElementById('editLastName').value,
      age: document.getElementById('editAge').value,
      avatarDataUrl: editAvatarDataUrl,
      currentPassword: document.getElementById('editCurrentPassword').value,
      newPassword: document.getElementById('editNewPassword').value,
      newPasswordConfirm: document.getElementById('editConfirmPassword').value
    });
    if (result?.error) { status.textContent = result.error; return; }
    editAvatarDataUrl = '';
    document.getElementById('editCurrentPassword').value = '';
    document.getElementById('editNewPassword').value = '';
    document.getElementById('editConfirmPassword').value = '';
    renderProfileState(result.state);
    status.textContent = 'Profiländerungen gespeichert.';
  } catch { status.textContent = 'Die Profiländerungen konnten nicht gespeichert werden.'; }
  finally { submit.disabled = false; }
});
document.getElementById('sakuraDragonOption').addEventListener('click', async () => {
  const selected = browserProfileState.profile?.profileFrame === 'sakura-dragon';
  const result = await window.browserAPI.setProfileFrame(selected ? 'none' : 'sakura-dragon');
  if (result?.error) { document.getElementById('profileFrameStatus').textContent = result.error; return; }
  renderProfileState(result.state);
  document.getElementById('profileFrameStatus').textContent = selected ? 'Profilrahmen entfernt.' : 'Sakura-Drachenrahmen ausgewählt.';
});
document.getElementById('logoutProfileButton').addEventListener('click', async () => {
  if (!window.confirm('Abmelden? Alle geöffneten Tabs werden geschlossen.')) return;
  closePanels();
  const result = await window.browserAPI.logoutProfile();
  if (result?.error) { document.getElementById('profileEditStatus').textContent = result.error; return; }
  renderProfileState(result.state);
});
window.browserAPI.getProfile().then(renderProfileState).catch(() => renderProfileState(null));
applyDesignPrefs();
renderShortcuts();
renderSidebarShortcuts();
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') { event.preventDefault(); showAddressToolbar(); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 't') { event.preventDefault(); window.browserAPI.newTab(); }
  if (event.key === 'Escape') {
    if (!shortcutModal.hidden) { closeShortcutDialog(); return; }
    closePanels(); hideAddressToolbar();
  }
});

