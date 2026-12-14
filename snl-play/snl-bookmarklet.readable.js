(function(){
'use strict';
globalThis.SNL_DATA_URL="https://piotereks.top/snl-play/data/snl_vids_improved.json";
/* SNL bookmarklet core. Plain IIFE: works in a browser <script> and in Node
   via dynamic import (side effect installs globalThis.SNLBookmarklet). */
(function () {
  'use strict';

  const HISTORY_ENDPOINT = 'https://www.youtube.com/youtubei/v1/browse';
  const MAX_HISTORY_PAGES = 60;

  function str(v) { return v === null || v === undefined ? '' : String(v); }

  function numbersIn(value) {
    const s = str(value);
    if (/compilation|unknown/i.test(s)) return [];
    const out = [];
    // Handles "1", "S43E18; S44E14", "1; 2", "S1E1; S1E5" etc.
    const epMatches = s.matchAll(/S\s*(\d+)\s*E\s*(\d+)/gi);
    for (const m of epMatches) out.push(+m[2]);
    if (out.length) return [...new Set(out)];
    for (const part of s.split(';')) {
      const n = part.trim().match(/^(\d+)$/);
      if (n) out.push(+n[1]);
    }
    return [...new Set(out)];
  }

  function seasonsOf(row) { return numbersIn(row.season); }
  function episodesOf(row) { return numbersIn(row.episode); }
  function isCompilation(row) {
    return /compilation/i.test(str(row.season)) || /compilation/i.test(str(row.episode));
  }
  function isUnknownSeason(row) {
    return !str(row.season) || /unknown/i.test(str(row.season));
  }
  function isUnknownEpisode(row) {
    return !str(row.episode) || /unknown/i.test(str(row.episode));
  }

  function matchesSeason(row, sel) {
    const s = str(sel).toLowerCase();
    if (!s || s === 'all') return true;
    if (s === 'compilation') return isCompilation(row);
    if (s === 'unknown') return isUnknownSeason(row);
    const want = +s;
    if (!Number.isFinite(want)) return false;
    return seasonsOf(row).includes(want);
  }

  function matchesEpisode(row, sel, seasonSel) {
    const s = str(sel).toLowerCase();
    if (!s || s === 'all') return true;
    if (s === 'compilation') return isCompilation(row) || String(seasonSel).toLowerCase() === 'compilation';
    if (s === 'unknown') return isUnknownEpisode(row) && !isCompilation(row);
    const want = +s;
    if (!Number.isFinite(want)) return false;
    // Episode numbers repeat every season; honour a concrete season selection too.
    const season = str(seasonSel).toLowerCase();
    if (season && season !== 'all' && season !== 'compilation' && season !== 'unknown') {
      const ws = +season;
      const pairs = str(row.episode).matchAll(/S\s*(\d+)\s*E\s*(\d+)/gi);
      const found = [...pairs].some(m => +m[1] === ws && +m[2] === want);
      if (found) return true;
      // Plain numeric episode: only accept when the row's single season matches.
      const ss = seasonsOf(row);
      return episodesOf(row).includes(want) && (ss.length === 0 || ss.includes(ws));
    }
    return episodesOf(row).includes(want);
  }

  function playlistUrl(ids) {
    return 'https://www.youtube.com/watch_videos?video_ids=' + ids.join(',');
  }

  function filterVideos(data, opts) {
    const o = opts || {};
    const rows = (data && data.videos) || [];
    const watchedSet = o.watchedSet instanceof Set ? o.watchedSet : new Set();
    const useWatched = String(o.flag || 'all').toLowerCase() === 'not-watched';

    const selected = rows.filter(row =>
      matchesSeason(row, o.season) &&
      matchesEpisode(row, o.episode, o.season) &&
      (!useWatched || !watchedSet.has(row.id))
    );
    const ids = selected.map(r => r.id);
    return {
      rows: selected,
      total: rows.length,
      count: ids.length,
      ids,
      // One whole list: every matching id in a single watch_videos URL.
      urls: ids.length ? [playlistUrl(ids)] : [],
      watchedApplied: useWatched,
      watchedInSelection: useWatched ? rows.filter(r =>
        matchesSeason(r, o.season) && matchesEpisode(r, o.episode, o.season) && watchedSet.has(r.id)
      ).length : 0,
    };
  }

  /* Episode choices that really occur for the given season selection.
     Every returned value (and compilation/unknown flags) is backed by at
     least one row matching season+episode, so no nonexistent combination
     can be offered. */
  function episodeOptionsFor(data, seasonSel) {
    const rows = (data && data.videos) || [];
    const cands = new Set();
    for (const row of rows) for (const n of episodesOf(row)) cands.add(n);
    const episodes = [...cands]
      .filter(n => rows.some(r => matchesSeason(r, seasonSel) && matchesEpisode(r, String(n), seasonSel)))
      .sort((a, b) => a - b);
    return {
      episodes,
      compilation: rows.some(r => matchesSeason(r, seasonSel) && matchesEpisode(r, 'compilation', seasonSel)),
      unknown: rows.some(r => matchesSeason(r, seasonSel) && matchesEpisode(r, 'unknown', seasonSel)),
    };
  }

  function optionsFor(data) {
    const seasons = new Set(), episodes = new Set();
    for (const row of (data && data.videos) || []) {
      for (const n of seasonsOf(row)) seasons.add(n);
      for (const n of episodesOf(row)) episodes.add(n);
    }
    return {
      seasons: [...seasons].sort((a, b) => a - b),
      episodes: [...episodes].sort((a, b) => a - b),
    };
  }

  function makeTitle(phrase, date) {
    const d = date || new Date();
    const pad = n => String(n).padStart(2, '0');
    const p = (str(phrase).trim().replace(/\s+/g, '_').replace(/[^\w-]/g, '') || 'snl');
    return `tmp_${p}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  /* Playlist name derived from the selection criteria, e.g.
     tmp_S1_E1_20261214_1507, tmp_S40_allepisodes_notwatched_20261214_1507. */
  function selectionTitle(seasonSel, episodeSel, flagSel, date) {
    const s = str(seasonSel).toLowerCase();
    const e = str(episodeSel).toLowerCase();
    const seasonPart = /^\d+$/.test(s) ? 'S' + (+s)
      : (s === 'compilation' ? 'compilations' : s === 'unknown' ? 'unknownseason' : 'allseasons');
    const epPart = /^\d+$/.test(e) ? 'E' + (+e)
      : (e === 'compilation' ? 'compilations' : e === 'unknown' ? 'unknownE' : 'allepisodes');
    const flagPart = str(flagSel).toLowerCase() === 'not-watched' ? '_notwatched' : '';
    return makeTitle(`${seasonPart}_${epPart}${flagPart}`, date);
  }

  /* Exact selection criteria recorded as the playlist description, e.g.
     "SNL videos | season 1 | episode 1 | flag: all (default) | 4 videos | 2026-12-14 15:07". */
  function selectionDescription(seasonSel, episodeSel, flagSel, count, date) {
    const s = str(seasonSel).toLowerCase();
    const e = str(episodeSel).toLowerCase();
    const seasonPart = /^\d+$/.test(s) ? 'season ' + (+s) : 'season: ' + (s || 'unknown');
    const epPart = /^\d+$/.test(e) ? 'episode ' + (+e) : 'episode: ' + (e || 'unknown');
    const flagPart = str(flagSel).toLowerCase() === 'not-watched' ? 'not watched' : 'all (default)';
    const d = date || new Date();
    const pad = n => String(n).padStart(2, '0');
    const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return `SNL videos | ${seasonPart} | ${epPart} | flag: ${flagPart} | ${count} videos | ${when}`;
  }

  function idFromHref(href) {
    const m = str(href).match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  function collectFromDom(set) {
    const overlays = document.querySelectorAll('ytd-thumbnail-overlay-resume-playback-renderer');
    for (const overlay of overlays) {
      const host = overlay.closest('ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-rich-item-renderer, ytd-playlist-video-renderer') || overlay.parentElement;
      if (!host) continue;
      const link = host.querySelector('a[href*="watch?v="]');
      const id = link && idFromHref(link.getAttribute('href'));
      if (id) set.add(id);
    }
    return overlays.length;
  }

  function walkForHistory(node, ids, continuations, depth) {
    if (!node || depth > 60) return;
    if (Array.isArray(node)) {
      for (const v of node) walkForHistory(v, ids, continuations, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (/Renderer$/.test(key) && value && typeof value.videoId === 'string') {
        ids.add(value.videoId);
        continue;
      }
      if (key === 'continuation' && typeof value === 'string' && value.length > 20) {
        continuations.push(value);
        continue;
      }
      walkForHistory(value, ids, continuations, depth + 1);
    }
  }

  async function fetchHistoryPage(body, apiKey, version) {
    const url = `${HISTORY_ENDPOINT}?key=${encodeURIComponent(apiKey)}&prettyPrint=false`;
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: {
          client: { hl: 'en', gl: 'US', clientName: 'WEB', clientVersion: version },
        },
        ...body,
      }),
    });
    if (!res.ok) throw new Error('history request failed: ' + res.status);
    return res.json();
  }

  async function collectFromHistory(set) {
    const cfg = globalThis.ytcfg;
    if (!cfg || typeof cfg.get !== 'function') return { pages: 0, error: 'ytcfg unavailable' };
    const apiKey = cfg.get('INNERTUBE_API_KEY');
    const version = cfg.get('INNERTUBE_CLIENT_VERSION') || '2.20250101.00.00';
    if (!apiKey) return { pages: 0, error: 'no Innertube API key' };

    let body = { browseId: 'FEhistory' };
    let pages = 0;
    try {
      while (pages < MAX_HISTORY_PAGES) {
        const json = await fetchHistoryPage(body, apiKey, version);
        pages++;
        const ids = new Set(), continuations = [];
        walkForHistory(json, ids, continuations, 0);
        for (const id of ids) set.add(id);
        const next = continuations.find(Boolean);
        if (!next) break;
        body = { continuation: next };
      }
      return { pages, error: null };
    } catch (e) {
      return { pages, error: e && e.message ? e.message : String(e) };
    }
  }

  async function getWatchedSet() {
    const override = globalThis.__SNL_WATCHED_IDS__;
    if (override instanceof Set) return { set: new Set(override), source: 'override' };
    if (Array.isArray(override)) return { set: new Set(override), source: 'override' };

    const set = new Set();
    let domOverlays = 0;
    try { if (typeof document !== 'undefined') domOverlays = collectFromDom(set); } catch (e) { /* ignore */ }
    const hist = await collectFromHistory(set);
    return { set, domOverlays, historyPages: hist.pages, historyError: hist.error, source: 'youtube' };
  }

  function readCookie(name) {
    let jar = '';
    try { if (typeof document !== 'undefined' && document.cookie) jar = document.cookie; } catch (e) { /* ignore */ }
    if (!jar && globalThis.document && globalThis.document.cookie) jar = globalThis.document.cookie;
    for (const part of String(jar).split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return '';
  }

  async function sapisidHash(sapisid, origin, tsOverride) {
    const ts = tsOverride === undefined ? Math.floor(Date.now() / 1000) : tsOverride;
    const data = new TextEncoder().encode(`${ts} ${sapisid} ${origin}`);
    const buf = await globalThis.crypto.subtle.digest('SHA-1', data);
    const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    return { ts, header: `SAPISIDHASH ${ts}_${hex}` };
  }

  /* Maintains the one fixed real playlist (always the same list, title
     given by the caller — "SNL Current Queue"): reuses it when it
     exists, otherwise creates it. Existing contents are emptied first,
     the description is set to the exact selection criteria, then the
     selection is added in batches. Must run on youtube.com, logged in.
     Never throws. */
  async function createRealPlaylist(title, description, ids) {
    const cfg = globalThis.ytcfg;
    const get = k => { try { return cfg && typeof cfg.get === 'function' ? cfg.get(k) : null; } catch (e) { return null; } };
    const apiKey = get('INNERTUBE_API_KEY');
    const version = get('INNERTUBE_CLIENT_VERSION') || '2.20250101.00.00';
    if (!apiKey) return { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: 'INNERTUBE_API_KEY unavailable (not on a YouTube page?)' };
    const origin = (globalThis.location && globalThis.location.origin) || 'https://www.youtube.com';
    const sapisid = readCookie('SAPISID') || readCookie('__Secure-3PAPISID');
    if (!sapisid) return { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: 'Not logged in to YouTube (no SAPISID cookie). Log in, then click the bookmarklet again.' };
    const auth = await sapisidHash(sapisid, origin);
    const headers = {
      'Content-Type': 'application/json',
      Authorization: auth.header,
      'X-Origin': origin,
      'X-Goog-AuthUser': String(get('SESSION_INDEX') || '0'),
    };
    const visitor = get('VISITOR_DATA');
    const ctx = {
      context: {
        client: {
          hl: 'en', gl: 'US', clientName: 'WEB', clientVersion: version, platform: 'DESKTOP',
          ...(visitor ? { visitorData: visitor } : {}),
        },
      },
    };
    const post = async (name, body) => {
      const res = await fetch(`https://www.youtube.com/youtubei/v1/${name}?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
        method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify(body),
      });
      let json = null;
      try { json = await res.json(); } catch (e) { /* ignore */ }
      if (!res.ok || (json && json.error)) {
        const m = json && json.error ? (json.error.message || ('API error ' + json.error.code)) : ('HTTP ' + res.status);
        throw new Error(m);
      }
      return json || {};
    };
    const collectPlaylistPairs = (node, pairs, seen, continuations, depth) => {
      if (!node || depth > 60) return;
      if (Array.isArray(node)) { for (const v of node) collectPlaylistPairs(v, pairs, seen, continuations, depth + 1); return; }
      if (typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'playlistVideoRenderer' && value && typeof value.videoId === 'string') {
          const setVideoId = typeof value.setVideoId === 'string' ? value.setVideoId : null;
          const dedupeKey = setVideoId || value.videoId;
          if (!seen.has(dedupeKey)) { seen.add(dedupeKey); pairs.push({ videoId: value.videoId, setVideoId }); }
          continue;
        }
        if (key === 'continuation' && typeof value === 'string' && value.length > 20) { continuations.push(value); continue; }
        collectPlaylistPairs(value, pairs, seen, continuations, depth + 1);
      }
    };
    const listPlaylistItems = async pid => {
      const pairs = [], seen = new Set();
      let continuation = null;
      for (let page = 0; page < 20; page++) {
        const body = continuation ? { ...ctx, continuation } : { ...ctx, browseId: 'VL' + pid };
        const json = await post('browse', body);
        const conts = [];
        collectPlaylistPairs(json, pairs, seen, conts, 0);
        continuation = conts.find(Boolean) || null;
        if (!continuation) break;
      }
      return pairs;
    };
    const QUEUE_STORAGE_KEY = 'snl-current-queue-id';
    const storageGet = () => { try { return globalThis.localStorage ? globalThis.localStorage.getItem(QUEUE_STORAGE_KEY) : null; } catch (e) { return null; } };
    const storageSet = pid => { try { if (globalThis.localStorage) globalThis.localStorage.setItem(QUEUE_STORAGE_KEY, pid); } catch (e) { /* ignore */ } };
    const findHeaderTitle = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 60) return null;
      if (Array.isArray(node)) { for (const v of node) { const r = findHeaderTitle(v, depth + 1); if (r) return r; } return null; }
      const header = node.playlistHeaderRenderer;
      if (header && header.title) {
        if (Array.isArray(header.title.runs)) return header.title.runs.map(r => r.text || '').join('');
        if (typeof header.title.simpleText === 'string') return header.title.simpleText;
      }
      for (const v of Object.values(node)) { const r = findHeaderTitle(v, depth + 1); if (r) return r; }
      return null;
    };
    const verifyStoredQueue = async pid => {
      try {
        const json = await post('browse', { ...ctx, browseId: 'VL' + pid });
        return findHeaderTitle(json, 0) === title;
      } catch (e) { return false; }
    };
    const collectAggregationPairs = (node, pairs, depth) => {
      if (!node || typeof node !== 'object' || depth > 60) return;
      if (Array.isArray(node)) { for (const v of node) collectAggregationPairs(v, pairs, depth + 1); return; }
      if (typeof node.contentId === 'string' && node.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
        const t = node.metadata && node.metadata.lockupMetadataViewModel && node.metadata.lockupMetadataViewModel.title && node.metadata.lockupMetadataViewModel.title.content;
        if (typeof t === 'string') pairs.push({ id: node.contentId, title: t });
      }
      for (const v of Object.values(node)) collectAggregationPairs(v, pairs, depth + 1);
    };
    const findContinuation = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 60) return null;
      if (Array.isArray(node)) { for (const v of node) { const r = findContinuation(v, depth + 1); if (r) return r; } return null; }
      if (node.continuationCommand && typeof node.continuationCommand.token === 'string') return node.continuationCommand.token;
      for (const v of Object.values(node)) { const r = findContinuation(v, depth + 1); if (r) return r; }
      return null;
    };
    const findQueueInAggregation = async () => {
      let continuation = null;
      for (let page = 0; page < 12; page++) {
        const body = continuation ? { ...ctx, continuation } : { ...ctx, browseId: 'FEplaylist_aggregation' };
        let json;
        try { json = await post('browse', body); } catch (e) { return null; }
        const pairs = [];
        collectAggregationPairs(json, pairs, 0);
        const hit = pairs.find(p => p.title === title);
        if (hit) return hit.id;
        continuation = findContinuation(json, 0);
        if (!continuation) break;
      }
      return null;
    };
    const list = (ids || []).filter(Boolean);
    if (!list.length) return { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: 'No videos to add' };
    const descText = description || '';
    let playlistId = null, added = 0, cleared = 0, descriptionSet = false;
    try {
      // Reuse the one fixed list: stored id first (verified by header
      // title), then exact-title search, otherwise create it.
      const storedId = storageGet();
      if (storedId && await verifyStoredQueue(storedId)) playlistId = storedId;
      if (!playlistId) playlistId = await findQueueInAggregation();
      if (!playlistId) {
        const created = await post('playlist/create', { ...ctx, title, description: descText });
        playlistId = created.playlistId || null;
        if (!playlistId) throw new Error('playlist/create returned no playlistId');
        descriptionSet = true; // set at creation
      }
      storageSet(playlistId);
      // Empty the whole list before adding anything.
      try {
        const existing = await listPlaylistItems(playlistId);
        const removable = existing.filter(p => p.setVideoId);
        for (let i = 0; i < removable.length; i += 50) {
          const actions = removable.slice(i, i + 50).map(p => ({ setVideoId: p.setVideoId, action: 'ACTION_REMOVE_VIDEO' }));
          await post('browse/edit_playlist', { ...ctx, playlistId, actions });
          cleared += actions.length;
        }
      } catch (e) { /* best-effort emptying; adding proceeds */ }
      if (!descriptionSet) {
        try {
          await post('browse/edit_playlist', { ...ctx, playlistId, actions: [{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription: descText }] });
          descriptionSet = true;
        } catch (e) { /* reported via descriptionSet=false */ }
      }
      // Add via browse/edit_playlist actions (the endpoint the YouTube
      // web UI itself uses; there is no playlist/add route in innertube).
      for (let i = 0; i < list.length; i += 50) {
        const actions = list.slice(i, i + 50).map(id => ({ addedVideoId: id, action: 'ACTION_ADD_VIDEO' }));
        await post('browse/edit_playlist', { ...ctx, playlistId, actions });
        added += actions.length;
      }
      return { ok: true, playlistId, added, cleared, descriptionSet, error: null };
    } catch (e) {
      return { ok: false, playlistId, added, cleared, descriptionSet, error: e && e.message ? e.message : String(e) };
    }
  }

  /* Bridge installed by the bookmarklet on the YouTube tab. The helper
     panel (localhost origin) asks it for watch history and playlist
     creation; both need the youtube.com origin. */
  function installBridge(helperOrigin) {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return null;
    if (globalThis.__SNL_BRIDGE__) return globalThis.__SNL_BRIDGE__;
    const api = { helperOrigin: helperOrigin || null };
    window.addEventListener('message', async e => {
      if (api.helperOrigin && e.origin !== api.helperOrigin) return;
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      const reply = m => { try { e.source.postMessage(m, e.origin); } catch (err) { /* ignore */ } };
      if (d.type === 'snl:getWatched') {
        try {
          const r = await getWatchedSet();
          reply({ type: 'snl:watchedResult', requestId: d.requestId, ids: [...r.set], error: r.historyError || null });
        } catch (err) {
          reply({ type: 'snl:watchedResult', requestId: d.requestId, ids: [], error: err && err.message ? err.message : String(err) });
        }
      } else if (d.type === 'snl:createPlaylist') {
        const r = await createRealPlaylist(d.title, d.description, d.ids);
        reply({ type: 'snl:playlistResult', requestId: d.requestId, ok: r.ok, playlistId: r.playlistId, added: r.added, cleared: r.cleared || 0, descriptionSet: !!r.descriptionSet, error: r.error });
      }
    });
    globalThis.__SNL_BRIDGE__ = api;
    return api;
  }

  function bridgeRequest(payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      const opener = typeof window !== 'undefined' ? window.opener : null;
      if (!opener || opener === window) { resolve(null); return; }
      const requestId = 'snl-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      let done = false;
      const onMsg = e => {
        if (e.source !== opener) return;
        const d = e.data;
        if (!d || d.requestId !== requestId) return;
        finish(() => resolve(d));
      };
      const timer = setTimeout(() => finish(() => reject(new Error('YouTube bridge timed out — is the YouTube tab still open?'))), timeoutMs || 90000);
      const finish = fn => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        fn();
      };
      window.addEventListener('message', onMsg);
      try {
        opener.postMessage({ ...payload, requestId }, '*');
      } catch (err) {
        finish(() => reject(err));
      }
    });
  }

  async function getWatchedViaBridge(timeoutMs) {
    try {
      const r = await bridgeRequest({ type: 'snl:getWatched' }, timeoutMs);
      if (r && r.type === 'snl:watchedResult') return { ids: r.ids || [], error: r.error || null };
      return { ids: [], error: 'bridge unavailable (open the panel via the bookmarklet on YouTube)' };
    } catch (e) {
      return { ids: [], error: e && e.message ? e.message : String(e) };
    }
  }

  async function createPlaylistViaBridge(title, description, ids, timeoutMs) {
    try {
      const r = await bridgeRequest({ type: 'snl:createPlaylist', title, description, ids }, timeoutMs);
      if (r && r.type === 'snl:playlistResult') return r;
      return { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: 'bridge unavailable (open the panel via the bookmarklet on YouTube)' };
    } catch (e) {
      return { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: e && e.message ? e.message : String(e) };
    }
  }

  async function loadData(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('JSON request failed: ' + res.status + ' ' + res.statusText);
    const data = await res.json();
    if (!data || !Array.isArray(data.videos)) throw new Error('JSON has no videos array');
    return data;
  }

  globalThis.SNLBookmarklet = {
    str, numbersIn, seasonsOf, episodesOf, isCompilation, isUnknownSeason, isUnknownEpisode,
    matchesSeason, matchesEpisode, playlistUrl, filterVideos, optionsFor, episodeOptionsFor,
    makeTitle, selectionTitle, selectionDescription, idFromHref, getWatchedSet, loadData,
    readCookie, sapisidHash, createRealPlaylist,
    installBridge, getWatchedViaBridge, createPlaylistViaBridge,
  };
})();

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
    const createBtn = el('button', { id: 'snl-create' }, 'Create temp list');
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
      if (String(flagSel.value) !== 'not-watched') { watched = null; updateCount(); return Promise.resolve(null); }
      if (!watchedPromise) {
        setStatus(status, 'Reading YouTube watch history…');
        watchedPromise = fetchWatchedSet().then(result => {
          watched = result;
          const h = result.historyError ? ' (history: ' + result.historyError + ')' : '';
          setStatus(status, 'Watch history: ' + result.set.size + ' videos' + h, result.set.size ? 'ok' : '');
          updateCount();
          return result;
        }).catch(e => {
          watchedPromise = null;
          setStatus(status, 'Watch history failed: ' + (e && e.message ? e.message : e), 'error');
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
    function refreshEpisodeOptions(reset) {
      if (!data) return;
      const keep = reset ? 'all' : (episodeSel.value || 'all');
      const es = C.episodeOptionsFor(data, seasonSel.value);
      clearEl(episodeSel);
      episodeSel.appendChild(el('option', { value: 'all' }, 'episode (all)'));
      for (const n of es.episodes) episodeSel.appendChild(el('option', { value: String(n) }, String(n)));
      if (es.compilation) episodeSel.appendChild(el('option', { value: 'compilation' }, 'compilation'));
      if (es.unknown) episodeSel.appendChild(el('option', { value: 'unknown' }, 'unknown'));
      episodeSel.value = [...episodeSel.options].some(o => o.value === keep) ? keep : 'all';
    }

    function updateCount() {
      const r = currentResult();
      if (!r) return;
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
        seasonSel.value = [...seasonSel.options].some(o => o.value === keepSeason) ? keepSeason : '1';
        refreshEpisodeOptions(true);
        flagSel.value = 'all';
        watchedPromise = null;
        watched = null;
        updateCount();
        setStatus(status, 'Loaded ' + data.total + ' videos.', 'ok');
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
      setStatus(status, 'Building playlist…');
      const w = await refreshWatched(false);
      const final = currentResult();
      if (!final.count) {
        if (newWin) newWin.close();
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
      const onYouTube = location.origin === 'https://www.youtube.com';
      let res;
      if (onYouTube && typeof C.createRealPlaylist === 'function') {
        res = await C.createRealPlaylist(title, description, final.ids);
      } else if (typeof C.createPlaylistViaBridge === 'function') {
        res = await C.createPlaylistViaBridge(title, description, final.ids, 300000);
      } else {
        res = { ok: false, playlistId: null, added: 0, cleared: 0, descriptionSet: false, error: 'playlist creation unavailable (reload the helper page)' };
      }
      const plUrl = res.playlistId ? 'https://www.youtube.com/playlist?list=' + res.playlistId : null;
      if (res.ok && plUrl) {
        if (newWin) newWin.location.href = plUrl;
        resultLink.appendChild(el('a', { href: plUrl, target: '_blank', rel: 'noopener' },
          'Open playlist "' + title + '" (' + res.added + ' videos)'));
        setStatus(status, 'Created playlist "' + title + '" with all ' + res.added + ' videos.' +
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
      if (newWin) newWin.close();
      setStatus(status,
        'Playlist creation failed: ' + (res.error || 'unknown error') +
        '. No list was opened — every list is created as one named playlist.',
        'error');
    }

    seasonSel.addEventListener('change', () => { refreshEpisodeOptions(false); updateCount(); });
    episodeSel.addEventListener('change', updateCount);
    flagSel.addEventListener('change', () => { updateCount(); refreshWatched(false); });
    reloadBtn.addEventListener('click', load);
    createBtn.addEventListener('click', create);

    load();
    return panel;
  };
})();

globalThis.SNL_openPanel();
})();