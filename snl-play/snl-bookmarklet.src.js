/* SNL bookmarklet panel source. The build script appends a call to
   SNL_openPanel() when producing the javascript: URL. This file is also
   loaded directly by snl-bookmarklet.html for testing. */
(function () {
  'use strict';

  const C = globalThis.SNLBookmarklet;
  const DEFAULT_URL = globalThis.SNL_DATA_URL || 'data/snl_vids_improved.json';

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'style') node.setAttribute('style', v);
      else node.setAttribute(k, v);
    }
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function injectStyle() {
    if (document.getElementById('snl-panel-style')) return;
    const s = el('style', { id: 'snl-panel-style' });
    s.textContent = `
#snl-panel{position:fixed;top:12px;right:12px;z-index:2147483647;width:360px;max-height:92vh;overflow:auto;
  background:#101418;color:#e8eaed;font:13px/1.45 Arial,sans-serif;border:1px solid #3c4043;border-radius:10px;
  box-shadow:0 8px 30px rgba(0,0,0,.6);padding:12px 14px}
#snl-panel h3{margin:0 0 8px;font-size:15px;font-weight:600}
#snl-panel label{display:block;margin:9px 0 3px;color:#9aa0a6;font-size:12px}
#snl-panel select,#snl-panel input[type=text]{width:100%;box-sizing:border-box;background:#202124;color:#e8eaed;
  border:1px solid #5f6368;border-radius:6px;padding:6px 8px;font:13px Arial,sans-serif}
#snl-panel .row{display:flex;gap:8px;margin-top:11px}
#snl-panel button{flex:1;background:#3b82f6;color:#fff;border:0;border-radius:6px;padding:8px 10px;
  font:600 13px Arial,sans-serif;cursor:pointer}
#snl-panel button.secondary{background:#3c4043}
#snl-panel button:disabled{opacity:.55;cursor:default}
#snl-panel .status{margin-top:10px;color:#bdc1c6;white-space:pre-wrap;word-break:break-word}
#snl-panel .status.error{color:#f28b82}
#snl-panel .status.ok{color:#81c995}
#snl-panel .resultlink{margin-top:8px}
#snl-panel .resultlink a{color:#8ab4f8;font-size:12px}
#snl-panel .close{position:absolute;top:8px;right:10px;background:transparent;color:#9aa0a6;flex:none;padding:2px 6px}
#snl-panel .meta{color:#9aa0a6;font-size:11px;margin-top:2px}`;
    document.head.appendChild(s);
  }

  function addSelect(parent, id, label, options) {
    parent.appendChild(el('label', { for: id }, label));
    const sel = el('select', { id: id });
    for (const [value, text] of options) sel.appendChild(el('option', { value: value }, text));
    parent.appendChild(sel);
    return sel;
  }

  // innerHTML is a Trusted Types sink on some pages (e.g. youtube.com);
  // clear children nodes instead.
  function clearEl(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function setStatus(target, msg, kind) {
    // Callers pass the status element itself (not the panel).
    target.textContent = msg;
    target.className = 'status' + (kind ? ' ' + kind : '');
  }

  globalThis.SNL_openPanel = function openPanel() {
    if (!C) { alert('SNLBookmarklet core not loaded'); return; }
    let panel = document.getElementById('snl-panel');
    if (panel) { panel.style.display = 'block'; panel.querySelector('select').focus(); return panel; }

    injectStyle();
    panel = el('div', { id: 'snl-panel' });
    panel.appendChild(el('h3', {}, 'SNL temp playlist'));
    const close = el('button', { class: 'close', title: 'Close panel' }, '✕');
    close.addEventListener('click', () => { panel.style.display = 'none'; });
    panel.appendChild(close);

    panel.appendChild(el('label', { for: 'snl-dataurl' }, 'JSON URL'));
    const dataUrl = el('input', { type: 'text', id: 'snl-dataurl', value: DEFAULT_URL, autocomplete: 'off' });
    panel.appendChild(dataUrl);

    const seasonSel = addSelect(panel, 'snl-season', 'Season', [['', 'loading seasons…']]);
    const episodeSel = addSelect(panel, 'snl-episode', 'Episode', [['all', 'episode (all)']]);
    const flagSel = addSelect(panel, 'snl-flag', 'Flag', [
      ['all', 'all (default)'],
      ['not-watched', 'not watched (YouTube history)'],
    ]);

    const count = el('div', { class: 'status' }, 'Loading JSON…');
    panel.appendChild(count);

    const row = el('div', { class: 'row' });
    const createBtn = el('button', { id: 'snl-create' }, 'Create List');
    const reloadBtn = el('button', { class: 'secondary', id: 'snl-reload' }, 'Reload JSON');
    row.appendChild(createBtn);
    row.appendChild(reloadBtn);
    panel.appendChild(row);

    const status = el('div', { class: 'status' }, '');
    panel.appendChild(status);
    const resultLink = el('div', { class: 'resultlink' });
    panel.appendChild(resultLink);
    document.body.appendChild(panel);

    let data = null;
    let watched = null;
    let watchedPromise = null;
    let watchedState = 'idle'; // idle | loading | ready

    // Persist every selection so the next panel open (any tab/window)
    // restores it: localStorage on this origin, plus a Domain=.youtube.com
    // cookie mirror so settings follow across www./m./music YouTube
    // subdomains, which have separate localStorage partitions.
    const SETTINGS_KEY = 'snl-bookmarklet-settings-v1';
    function readSavedSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw && typeof C.parseSettings === 'function') return C.parseSettings(raw);
      } catch (e) { /* fall through to cookie */ }
      try {
        if (typeof C.parseSettingsCookie === 'function') return C.parseSettingsCookie(document.cookie);
      } catch (e) { /* ignore */ }
      return null;
    }
    const savedSettings = readSavedSettings();
    if (savedSettings && savedSettings.dataUrl) dataUrl.value = savedSettings.dataUrl;
    function saveSettings() {
      const value = {
        season: seasonSel.value,
        episode: episodeSel.value,
        flag: flagSel.value,
        dataUrl: dataUrl.value.trim(),
      };
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(value)); } catch (e) { /* ignore */ }
      try {
        if (typeof C.settingsCookieValue === 'function') {
          document.cookie = C.SETTINGS_COOKIE_NAME + '=' + C.settingsCookieValue(value) +
            '; Domain=.youtube.com; Path=/; Max-Age=31536000; Secure; SameSite=Lax';
        }
      } catch (e) { /* non-YouTube origin: cookie is ignored by the browser */ }
    }

    async function fetchWatchedSet() {
      // Test override (harness ?watched=...) wins.
      if (globalThis.__SNL_WATCHED_IDS__ !== undefined) return C.getWatchedSet();
      const hasOpener = typeof window !== 'undefined' && window.opener && window.opener !== window;
      const onYouTube = location.origin === 'https://www.youtube.com';
      if (hasOpener && !onYouTube && typeof C.getWatchedViaBridge === 'function') {
        const r = await C.getWatchedViaBridge(90000);
        return { set: new Set(r.ids || []), historyError: r.error || null, source: 'bridge' };
      }
      return C.getWatchedSet();
    }

    function refreshWatched(force) {
      if (force) watchedPromise = null;
      if (String(flagSel.value) !== 'not-watched') { watched = null; watchedState = 'idle'; updateCount(); return Promise.resolve(null); }
      if (!watchedPromise) {
        watchedState = 'loading';
        setStatus(status, 'Reading YouTube watch history…');
        updateCount();
        watchedPromise = fetchWatchedSet().then(result => {
          watched = result;
          watchedState = 'ready';
          const h = result.historyError ? ' (history: ' + result.historyError + ')' : '';
          setStatus(status, 'Watched (>80%): ' + result.set.size + ' videos' + h, result.set.size ? 'ok' : '');
          updateCount();
          return result;
        }).catch(e => {
          watchedPromise = null;
          watchedState = 'idle';
          setStatus(status, 'Watch history failed: ' + (e && e.message ? e.message : e), 'error');
          updateCount();
          return null;
        });
      }
      return watchedPromise;
    }

    function currentResult() {
      if (!data) return null;
      return C.filterVideos(data, {
        season: seasonSel.value,
        episode: episodeSel.value,
        flag: flagSel.value,
        watchedSet: watched && watched.set,
      });
    }

    // Rebuild episode choices for the selected season: only values with
    // at least one matching row are offered. Keeps the current episode
    // when it also exists in the new season, otherwise resets to all.
    function refreshEpisodeOptions(reset, keepOverride) {
      if (!data) return;
      const keep = keepOverride !== undefined ? keepOverride : (reset ? 'all' : (episodeSel.value || 'all'));
      const es = C.episodeOptionsFor(data, seasonSel.value);
      clearEl(episodeSel);
      episodeSel.appendChild(el('option', { value: 'all' }, 'episode (all)'));
      for (const n of es.episodes) {
        const hostLabel = es.hosts && es.hosts[n] ? `E${n} - ${es.hosts[n]}` : String(n);
        episodeSel.appendChild(el('option', { value: String(n) }, hostLabel));
      }
      if (es.compilation) episodeSel.appendChild(el('option', { value: 'compilation' }, 'compilation'));
      if (es.unknown) episodeSel.appendChild(el('option', { value: 'unknown' }, 'unknown'));
      episodeSel.value = [...episodeSel.options].some(o => o.value === keep) ? keep : 'all';
    }

    function updateCount() {
      const r = currentResult();
      if (!r) return;
      // While history is still loading, never show a provisional count:
      // it would flip unpredictably once the watched set arrives.
      if (String(flagSel.value) === 'not-watched' && watchedState === 'loading') {
        count.textContent = 'Matching: … (reading watch history)';
        count.className = 'status';
        return;
      }
      const extra = r.watchedApplied ? ' · ' + r.watchedInSelection + ' watched excluded' : '';
      count.textContent = 'Matching: ' + r.count + ' of ' + r.total + ' videos' + extra;
      count.className = 'status' + (r.count ? ' ok' : '');
    }

    async function load() {
      const url = dataUrl.value.trim();
      if (!url) { setStatus(status, 'Enter a JSON URL.', 'error'); return; }
      setStatus(status, 'Loading ' + url + '…');
      createBtn.disabled = true;
      try {
        data = await C.loadData(url);
        const opts = C.optionsFor(data);
        const keepSeason = seasonSel.value;
        clearEl(seasonSel);
        for (const n of opts.seasons) seasonSel.appendChild(el('option', { value: String(n) }, String(n)));
        seasonSel.appendChild(el('option', { value: 'compilation' }, 'compilation'));
        // No 'all seasons' option. No 'unknown' season either: it matches
        // 0 rows in this data, so offering it would be a nonexistent choice.
        const restoredSeason = savedSettings && savedSettings.season;
        seasonSel.value = [...seasonSel.options].some(o => o.value === restoredSeason) ? restoredSeason
          : ([...seasonSel.options].some(o => o.value === keepSeason) ? keepSeason : '1');
        refreshEpisodeOptions(false, (savedSettings && savedSettings.episode) || 'all');
        flagSel.value = (savedSettings && savedSettings.flag) || 'all';
        watchedPromise = null;
        watched = null;
        watchedState = 'idle';
        saveSettings();
        updateCount();
        setStatus(status, 'Loaded ' + data.total + ' videos.', 'ok');
        if (flagSel.value === 'not-watched') refreshWatched(false);
      } catch (e) {
        data = null;
        setStatus(status, 'Load failed: ' + (e && e.message ? e.message : e), 'error');
      } finally {
        createBtn.disabled = false;
      }
    }

    async function create() {
      const r = currentResult();
      if (!r) { setStatus(status, 'Load the JSON first.', 'error'); return; }
      const newWin = window.open('about:blank', '_blank');
      // Immediately explain the blank tab: creation (especially for
      // large selections) takes a while, and this tab is navigated to
      // the finished playlist when done. Text is updated with progress.
      let progressEl = null;
      const setProgress = text => {
        try { if (progressEl) progressEl.textContent = text; } catch (e) { /* ignore */ }
      };
      if (newWin) {
        try {
          newWin.document.title = 'Creating playlist…';
          progressEl = newWin.document.createElement('div');
          progressEl.textContent = 'Creating playlist… this tab will open the finished list.';
          progressEl.style.cssText = 'font:16px Arial,sans-serif;margin:40px;color:#202124';
          newWin.document.body.appendChild(progressEl);
        } catch (e) { progressEl = null; }
      }
      setStatus(status, 'Building playlist…');
      const w = await refreshWatched(false);
      const final = currentResult();
      if (!final.count) {
        setProgress('No videos match those filters. You can close this tab.');
        setStatus(status, 'No videos match those filters.', 'error');
        return;
      }
      // One fixed list for every search: name never changes, the exact
      // criteria go into its description.
      const title = 'SNL Current Queue';
      const description = typeof C.selectionDescription === 'function'
        ? C.selectionDescription(seasonSel.value, episodeSel.value, flagSel.value, final.count)
        : '';
      clearEl(resultLink);
      // The created list must carry a name derived from the selection
      // criteria. Temp (watch_videos) lists are always "Untitled List"
      // on YouTube and cannot be named, so every list — whatever its
      // size — is created the same way: one named real playlist.
      setStatus(status, 'Creating playlist "' + title + '" with ' + final.count + ' videos on YouTube…');
      setProgress('Creating playlist "' + title + '" with ' + final.count + ' videos…');
      const onProgress = p => {
        let text;
        if (p.added) text = 'Creating playlist "' + title + '": added ' + p.added + ' of ' + p.total + ' videos…';
        else if (p.cleared) text = 'Creating playlist "' + title + '": emptied ' + p.cleared + ' previous videos…';
        else text = 'Creating playlist "' + title + '" with ' + p.total + ' videos…';
        setProgress(text);
        setStatus(status, text);
      };
      const onYouTube = location.origin === 'https://www.youtube.com';
      let res;
      if (onYouTube && typeof C.createRealPlaylist === 'function') {
        res = await C.createRealPlaylist(title, description, final.ids, onProgress);
      } else if (typeof C.createPlaylistViaBridge === 'function') {
        res = await C.createPlaylistViaBridge(title, description, final.ids, 300000, onProgress);
      } else {
        res = { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: 'playlist creation unavailable (reload the helper page)' };
      }
      const plUrl = res.playlistId ? 'https://www.youtube.com/playlist?list=' + res.playlistId : null;
      if (res.ok && plUrl) {
        if (newWin) newWin.location.href = plUrl;
        resultLink.appendChild(el('a', { href: plUrl, target: '_blank', rel: 'noopener' },
          'Open playlist "' + title + '" (' + final.count + ' videos + END)'));
        setStatus(status, 'Created playlist "' + title + '" with all ' + final.count + ' videos (+ END OF LIST clip).' +
          (res.cleared ? ' Previous contents emptied first (' + res.cleared + ' removed).' : '') +
          (res.descriptionSet === false ? ' (description could not be updated)' : ''), 'ok');
        return;
      }
      if (plUrl) {
        // Partial creation: the named playlist exists with some videos.
        if (newWin) newWin.location.href = plUrl;
        resultLink.appendChild(el('a', { href: plUrl, target: '_blank', rel: 'noopener' },
          'Open partial playlist "' + title + '" (' + res.added + ' videos)'));
        setStatus(status,
          'Playlist "' + title + '" created but incomplete after ' + res.added + ' videos: ' + (res.error || 'unknown error'),
          'error');
        return;
      }
      setProgress('Playlist creation failed: ' + (res.error || 'unknown error') + '. You can close this tab.');
      setStatus(status,
        'Playlist creation failed: ' + (res.error || 'unknown error') +
        '. No list was opened — every list is created as one named playlist.',
        'error');
    }

    seasonSel.addEventListener('change', () => { refreshEpisodeOptions(false); saveSettings(); updateCount(); });
    episodeSel.addEventListener('change', () => { saveSettings(); updateCount(); });
    flagSel.addEventListener('change', () => { saveSettings(); updateCount(); refreshWatched(false); });
    dataUrl.addEventListener('change', saveSettings);
    reloadBtn.addEventListener('click', load);
    createBtn.addEventListener('click', create);

    load();
    return panel;
  };
})();
