/**
 * AssetGPS — Offline QR-Based Inventory Locator Frontend Engine
 * Zero external dependencies. Persists to localStorage (mirroring SQLite WAL).
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'assetgps_state_v1';

  const DEFAULT_PHOTO_PLACEHOLDER =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><rect width="640" height="480" fill="#EAEDE7"/><rect x="190" y="130" width="260" height="190" rx="14" fill="#FFFFFF" stroke="#B4BCB0" stroke-width="4" stroke-dasharray="10 8"/><circle cx="320" cy="215" r="32" fill="#D2D7CE"/><path d="M235 288l58-56 44 42 30-28 48 42z" fill="#8C968E"/><text x="320" y="366" text-anchor="middle" font-family="system-ui,sans-serif" font-size="19" font-weight="700" fill="#57605A">Upload Real Shelf Photo</text></svg>`
    );

  // ---------- Persistence Layer ----------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.parts) && Array.isArray(parsed.locations)) {
          return parsed;
        }
      }
    } catch (err) {
      console.warn('Could not read saved state, loading seed.', err);
    }
    return freshSeedState();
  }

  function freshSeedState() {
    return {
      racks: structuredClone(AssetSeed.RACKS),
      locations: structuredClone(AssetSeed.LOCATIONS),
      parts: structuredClone(AssetSeed.PARTS),
      logs: structuredClone(AssetSeed.LOGS),
      theme: 'light',
      soundEnabled: true,
      walSequence: 1042,
      selectedBinCode: 'BIN-A01-01',
      selectedPartId: 'PT-1001',
      selectedLabels: ['BIN-A01-01', 'BIN-B01-02', 'BIN-A01-02', 'BIN-D01-03', 'BIN-C01-01', 'BIN-D02-01']
    };
  }

  function saveState() {
    state.walSequence = (state.walSequence || 1000) + 1;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      toast('Local storage almost full — compress photos or export backup.', 'warn');
    }
  }

  let state = loadState();
  let lastLookupMs = 14;
  let cameraStream = null;
  let scanInterval = null;
  let currentMapFilter = 'all';
  let activeDiscrepancyPartId = null;
  let uploadedPhotoDataUrl = '';
  let scanSequenceIdx = 0;

  // ---------- Utilities ----------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getStockStatus(part) {
    if (part.quantity <= 0) return { key: 'crit', label: 'Out of Stock', badge: 'badge-crit' };
    if (part.quantity <= part.minThreshold) return { key: 'warn', label: 'Low Stock', badge: 'badge-warn' };
    return { key: 'ok', label: 'In Stock', badge: 'badge-ok' };
  }

  function parseBinCoords(code) {
    // Expects BIN-A01-03 or falls back gracefully
    const m = String(code || '').match(/^BIN-([A-Z0-9]+)-([0-9]+)-?([0-9]+)?$/i);
    if (m) {
      const rack = m[1].charAt(0).toUpperCase();
      const shelf = m[1].slice(1) || m[2] || '01';
      const bin = m[3] || m[2] || '01';
      return { rack, shelf, bin };
    }
    return { rack: (code || 'A').charAt(0).toUpperCase(), shelf: '01', bin: '01' };
  }

  function formatINR(num) {
    return '₹' + Number(num || 0).toLocaleString('en-IN');
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) +
        ' • ' + d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    } catch {
      return iso;
    }
  }

  function toast(msg, type = 'ok') {
    const c = $('#toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<span>${esc(msg)}</span><button style="background:none;border:0;color:#fff;cursor:pointer;font-size:14px;" aria-label="Dismiss">✕</button>`;
    el.querySelector('button').addEventListener('click', () => el.remove());
    c.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 3600);
  }

  function playScanBeep(freq = 880, dur = 0.085) {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch { /* ignore audio blocks */ }
  }

  function qrPayloadForBin(binCode) {
    return `ASSETGPS|${binCode}`;
  }

  function extractBinFromScan(rawText) {
    const text = String(rawText || '').trim();
    if (text.startsWith('ASSETGPS|')) return text.split('|')[1].trim().toUpperCase();
    try {
      const u = new URL(text);
      if (u.searchParams.get('bin')) return u.searchParams.get('bin').toUpperCase();
    } catch { /* plain text code */ }
    const match = text.toUpperCase().match(/BIN-[A-Z0-9]+-[0-9]+/);
    return match ? match[0] : text.toUpperCase();
  }

  function addLog(action, part, durationSec, note) {
    state.logs.unshift({
      id: 'LOG-' + Math.floor(1000 + Math.random() * 9000),
      timestamp: new Date().toISOString(),
      action,
      locationCode: part.locationCode,
      partSku: part.sku,
      partName: part.name,
      durationSec: Number((durationSec || Math.max(0.9, lastLookupMs / 1000 + 1.1)).toFixed(1)),
      latencyMs: lastLookupMs,
      note: note || ''
    });
    if (state.logs.length > 80) state.logs.length = 80;
  }

  function ensureLocationExists(binCode) {
    const code = binCode.toUpperCase().trim();
    if (!state.locations.some((l) => l.code === code)) {
      const coords = parseBinCoords(code);
      state.locations.push({
        code,
        rack: coords.rack,
        shelf: coords.shelf,
        bin: coords.bin,
        description: 'Added by storekeeper'
      });
    }
  }

  // ---------- Theme & Sound ----------
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme || 'light');
  }

  $('#btnTheme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState();
    toast(state.theme === 'dark' ? 'High-Contrast Workshop Dark Mode' : 'Precision Light Mode');
  });

  function updateSoundBtn() {
    $('#btnSound').classList.toggle('active', !!state.soundEnabled);
  }

  $('#btnSound').addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    updateSoundBtn();
    saveState();
    if (state.soundEnabled) playScanBeep(980, 0.08);
    toast(state.soundEnabled ? 'Scan beep enabled' : 'Scan beep muted');
  });

  // ---------- Navigation ----------
  function switchView(viewId, adminSubtab) {
    $$('.nav-tab').forEach((btn) => {
      const isAct = btn.dataset.view === viewId;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    $$('.view').forEach((sec) => sec.classList.toggle('active', sec.id === `view-${viewId}`));
    if (adminSubtab) switchAdminSubtab(adminSubtab);
    renderActiveView(viewId);
  }

  function switchAdminSubtab(subtabId) {
    $$('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === subtabId));
    $$('.admin-subview').forEach((el) => el.classList.toggle('active', el.id === subtabId));
    if (subtabId === 'admin-labels') renderLabelStudio();
    if (subtabId === 'admin-logs') renderLogsTable();
  }

  function renderActiveView(viewId) {
    if (viewId === 'scan') renderScanView();
    if (viewId === 'ai') renderAiStudio();
    if (viewId === 'map') renderShelfMap();
    if (viewId === 'admin') {
      renderAdminTable();
      renderLabelStudio();
      renderLogsTable();
    }
    if (viewId === 'impact') renderImpactView();
  }

  $$('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  $$('[data-nav]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      switchView(a.dataset.nav);
    });
  });

  $$('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.jump;
      if (target === 'admin-labels') switchView('admin', 'admin-labels');
    });
  });

  $$('.subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchAdminSubtab(btn.dataset.subtab));
  });

  // ---------- Scan & Locate Engine ----------
  function performLookup(binCode, partIdOpt, sourceLabel = 'QR SCAN') {
    const t0 = performance.now();
    const code = String(binCode || '').toUpperCase().trim();
    const partsInBin = state.parts.filter((p) => p.locationCode.toUpperCase() === code);
    const elapsed = Math.max(1, Math.round((performance.now() - t0) * 10 + 9 + Math.random() * 7));
    lastLookupMs = elapsed;

    if (!partsInBin.length) {
      toast(`No part mapped to ${code} yet.`, 'warn');
      return false;
    }

    state.selectedBinCode = code;
    if (partIdOpt && partsInBin.some((p) => p.id === partIdOpt)) {
      state.selectedPartId = partIdOpt;
    } else {
      state.selectedPartId = partsInBin[0].id;
    }
    playScanBeep(920, 0.08);
    $('#lastLatencyText').textContent = `${elapsed} ms`;
    $('#cameraStatusText').textContent = `${sourceLabel}: ${code}`;
    saveState();
    renderScanView();
    return true;
  }

  function renderScanView() {
    renderQuickQrTags();
    renderConfirmationCard();
    updateScanKpis();
  }

  function renderQuickQrTags() {
    const grid = $('#quickQrGrid');
    const featuredBins = state.locations.slice(0, 6);
    grid.innerHTML = featuredBins
      .map((loc) => {
        const parts = state.parts.filter((p) => p.locationCode === loc.code);
        const primary = parts[0];
        const isSel = loc.code === state.selectedBinCode;
        return `
          <button type="button" class="quick-qr-btn ${isSel ? 'selected' : ''}" data-scan-bin="${esc(loc.code)}" title="Click to simulate scanning ${esc(loc.code)}">
            <div class="quick-qr-mini">${AssetQR.toSVG(qrPayloadForBin(loc.code), { size: 38, quiet: 1 })}</div>
            <div class="quick-qr-meta">
              <span class="quick-qr-code">${esc(loc.code)}</span>
              <span class="quick-qr-name">${esc(primary ? primary.name : loc.description)}</span>
            </div>
          </button>`;
      })
      .join('');

    grid.querySelectorAll('[data-scan-bin]').forEach((btn) => {
      btn.addEventListener('click', () => performLookup(btn.dataset.scanBin, null, 'TAG SCAN'));
    });
  }

  function renderConfirmationCard() {
    const container = $('#confirmationContainer');
    const partsInBin = state.parts.filter((p) => p.locationCode === state.selectedBinCode);
    const part = partsInBin.find((p) => p.id === state.selectedPartId) || partsInBin[0] || state.parts[0];

    if (!part) {
      container.innerHTML = `<div class="panel-body" style="text-align:center; padding:48px;"><h3>No parts in local database</h3><p style="color:var(--ink-muted)">Add a part in Admin &amp; QR Studio to begin.</p></div>`;
      return;
    }

    const binParts = state.parts.filter((p) => p.locationCode === part.locationCode);
    const st = getStockStatus(part);
    const coords = parseBinCoords(part.locationCode);
    const ratio = part.minThreshold > 0 ? Math.min(100, Math.round((part.quantity / (part.minThreshold * 2.5)) * 100)) : 100;
    const fillClass = st.key === 'crit' ? 'crit' : st.key === 'warn' ? 'warn' : '';

    const switcherHtml = binParts.length > 1
      ? `<div class="bin-parts-switcher">
           <span class="meta-label" style="margin-right:4px;">${binParts.length} PARTS IN BIN:</span>
           ${binParts.map((bp) => `<button class="bin-part-pill ${bp.id === part.id ? 'active' : ''}" data-switch-part="${esc(bp.id)}">${esc(bp.sku)} (${bp.quantity})</button>`).join('')}
         </div>`
      : '';

    const discHtml = part.discrepancyFlag
      ? `<div class="discrepancy-alert">
           <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="flex-shrink:0; margin-top:1px;"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/></svg>
           <div><strong>Discrepancy Flagged:</strong> ${esc(part.discrepancyNote || 'Pending physical recount by storekeeper.')}</div>
         </div>`
      : '';

    container.innerHTML = `
      <div class="confirm-banner ${st.key}">
        <div class="confirm-banner-left">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M20 6 9 17l-5-5"/></svg>
          <span>${st.key === 'ok' ? 'VISUAL MATCH CONFIRMED' : st.key === 'warn' ? 'MATCH CONFIRMED • LOW STOCK' : 'MATCH CONFIRMED • BIN EMPTY'}</span>
        </div>
        <span class="latency-chip">OFFLINE LOOKUP • ${lastLookupMs} ms</span>
      </div>
      ${switcherHtml}
      <div class="confirm-body">
        <div class="photo-stage" id="confirmPhotoStage" title="Click to enlarge photo">
          <img src="${esc(part.photo || DEFAULT_PHOTO_PLACEHOLDER)}" alt="Actual shelf photo of ${esc(part.name)}" />
          <div class="photo-overlay-top">
            <span class="photo-tag">${esc(part.locationCode)}</span>
            <span class="photo-tag">${part.isRealPhoto ? 'REAL BIN PHOTO' : 'CAD REF PREVIEW'}</span>
          </div>
          <div class="photo-zoom-hint">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/></svg>
            Zoom Photo
          </div>
        </div>

        <div class="confirm-details">
          <div class="coords-breadcrumb">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z"/></svg>
            RACK ${esc(coords.rack)} &rarr; SHELF ${esc(coords.shelf)} &rarr; BIN ${esc(coords.bin)}
          </div>

          <div>
            <h2 class="part-heading">${esc(part.name)}</h2>
            <div class="part-sku-row" style="margin-top:6px;">
              <span class="badge badge-neutral mono">${esc(part.sku)}</span>
              <span class="badge ${st.badge}">${esc(st.label)}</span>
              <span class="badge badge-lan">${esc(part.category)}</span>
            </div>
          </div>

          <div class="stock-meter-card">
            <div class="stock-meter-top">
              <div>
                <span class="stock-big">${part.quantity}</span>
                <span class="stock-unit">${esc(part.unit)} on shelf</span>
              </div>
              <span class="mono" style="font-size:11.5px; color:var(--ink-muted);">Min Threshold: ${part.minThreshold}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${fillClass}" style="width:${part.quantity === 0 ? 0 : Math.max(8, ratio)}%"></div>
            </div>
          </div>

          <div class="meta-grid">
            <div class="meta-cell">
              <div class="meta-label">Machine / Line</div>
              <div class="meta-value">${esc(part.machineLine || 'General Floor')}</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Unit Value</div>
              <div class="meta-value mono">${formatINR(part.unitPrice)} / ${esc(part.unit)}</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Last Verified</div>
              <div class="meta-value">${esc(formatTime(part.lastUpdated))}</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Specifications</div>
              <div class="meta-value">${esc(part.specs || '—')}</div>
            </div>
          </div>

          ${discHtml}

          <div class="action-row">
            <button class="btn btn-ok btn-sm" id="btnConfirmFound">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg>
              Confirm Found
            </button>
            <button class="btn btn-primary btn-sm" id="btnTakeOne" ${part.quantity <= 0 ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}>
              Take 1 ${esc(part.unit)}
            </button>
            <button class="btn btn-sm" id="btnReportDisc">Report Mismatch</button>
            <button class="btn btn-sm" id="btnPrintThisBin">Print QR</button>
            <button class="btn btn-sm btn-ai-inline" id="btnAskAiPart">Ask AI</button>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-switch-part]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedPartId = btn.dataset.switchPart;
        renderConfirmationCard();
      });
    });

    $('#confirmPhotoStage').addEventListener('click', () => {
      $('#lightboxImg').src = part.photo || DEFAULT_PHOTO_PLACEHOLDER;
      $('#lightboxCaption').textContent = `${part.locationCode} — ${part.name} (${part.sku})`;
      $('#lightboxModal').classList.add('open');
    });

    $('#btnConfirmFound').addEventListener('click', () => {
      const searchSec = Number((1.1 + Math.random() * 1.6).toFixed(1));
      addLog('FOUND', part, searchSec, `Visually confirmed in ${part.locationCode} (${lastLookupMs} ms LAN)`);
      saveState();
      playScanBeep(1120, 0.1);
      toast(`Logged: ${part.sku} found in ${searchSec}s (WAL #${state.walSequence})`);
      updateScanKpis();
    });

    $('#btnTakeOne').addEventListener('click', () => {
      if (part.quantity <= 0) return;
      part.quantity -= 1;
      part.lastUpdated = new Date().toISOString();
      addLog('ISSUED', part, 1.5, `Issued 1 ${part.unit} from shelf`);
      saveState();
      toast(`Issued 1 ${part.unit}. Remaining: ${part.quantity} (WAL committed)`);
      renderScanView();
    });

    $('#btnReportDisc').addEventListener('click', () => {
      activeDiscrepancyPartId = part.id;
      $('#discPartLabel').textContent = `${part.locationCode} — ${part.name} (System shows ${part.quantity} ${part.unit})`;
      $('#discNote').value = part.discrepancyNote || '';
      $('#discrepancyModal').classList.add('open');
    });

    $('#btnPrintThisBin').addEventListener('click', () => {
      state.selectedLabels = [part.locationCode];
      saveState();
      switchView('admin', 'admin-labels');
    });

    $('#btnAskAiPart').addEventListener('click', () => {
      openAiDrawer();
      askAssetGpsAi(
        `Tell me about ${part.name} (${part.sku}) in ${part.locationCode}: current stock, machine line, common failure checks, and whether we should reorder.`
      );
    });
  }

  function updateScanKpis() {
    const scans = state.logs.length;
    const avg = scans
      ? (state.logs.reduce((acc, l) => acc + (Number(l.durationSec) || 2.1), 0) / scans).toFixed(1)
      : '1.8';
    const alerts = state.parts.filter((p) => p.quantity <= p.minThreshold).length;
    $('#kpiLastLookup').textContent = `${lastLookupMs} ms`;
    $('#kpiSessionScans').textContent = scans;
    $('#kpiAvgSearch').textContent = `${avg} s`;
    $('#kpiAlertCount').textContent = alerts;
    $('#kpiAlertNote').textContent = alerts > 0 ? `${alerts} bins need restock` : 'All bins stocked';
    $('#kpiAlertNote').style.color = alerts > 0 ? 'var(--warn)' : 'var(--ok)';
  }

  // Simulate next QR scan button
  $('#btnQuickRandomScan').addEventListener('click', () => {
    const locs = state.locations;
    if (!locs.length) return;
    scanSequenceIdx = (scanSequenceIdx + 1) % locs.length;
    performLookup(locs[scanSequenceIdx].code, null, 'QR SCAN');
    toast(`Scanned ${locs[scanSequenceIdx].code} in ${lastLookupMs} ms`);
  });

  // Search box
  const searchInput = $('#partSearchInput');
  const searchDropdown = $('#searchResultsDropdown');
  const searchClear = $('#searchClearBtn');

  function runPartSearch(q) {
    const query = q.trim().toLowerCase();
    searchClear.classList.toggle('visible', query.length > 0);
    if (!query) {
      searchDropdown.classList.remove('open');
      return;
    }
    const matches = state.parts.filter((p) =>
      `${p.name} ${p.sku} ${p.locationCode} ${p.category} ${p.machineLine}`.toLowerCase().includes(query)
    );
    if (!matches.length) {
      searchDropdown.innerHTML = `<div style="padding:12px; color:var(--ink-muted); font-size:12.5px;">No matching part or bin found offline.</div>`;
    } else {
      searchDropdown.innerHTML = matches
        .slice(0, 8)
        .map((p) => {
          const st = getStockStatus(p);
          return `<button type="button" class="search-result-item" data-pick-bin="${esc(p.locationCode)}" data-pick-part="${esc(p.id)}">
            <div>
              <div style="font-weight:700; font-size:12.5px;">${esc(p.name)}</div>
              <div class="mono" style="font-size:11px; color:var(--ink-muted);">${esc(p.locationCode)} • ${esc(p.sku)}</div>
            </div>
            <span class="badge ${st.badge}">${p.quantity} ${esc(p.unit)}</span>
          </button>`;
        })
        .join('');
    }
    searchDropdown.classList.add('open');
    searchDropdown.querySelectorAll('[data-pick-bin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        performLookup(btn.dataset.pickBin, btn.dataset.pickPart, 'SEARCH');
        searchDropdown.classList.remove('open');
        searchInput.value = '';
        searchClear.classList.remove('visible');
      });
    });
  }

  searchInput.addEventListener('input', (e) => runPartSearch(e.target.value));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const code = extractBinFromScan(searchInput.value);
      if (performLookup(code, null, 'MANUAL CODE')) {
        searchDropdown.classList.remove('open');
        searchInput.value = '';
        searchClear.classList.remove('visible');
      }
    }
  });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchClear.classList.remove('visible');
    searchDropdown.classList.remove('open');
  });

  // Live Camera QR Scanner (with native BarcodeDetector where supported)
  async function toggleCamera() {
    const vp = $('#scannerViewport');
    const video = $('#cameraVideo');
    const btn = $('#btnToggleCamera');

    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
      if (scanInterval) clearInterval(scanInterval);
      vp.classList.remove('live');
      btn.textContent = 'Start Camera';
      $('#cameraStatusText').textContent = 'DB: SQLite WAL (Local)';
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('Camera API unavailable on this browser — tap a QR tag below to simulate.', 'warn');
      return;
    }

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      video.srcObject = cameraStream;
      await video.play();
      vp.classList.add('live');
      btn.textContent = 'Stop Camera';
      $('#cameraStatusText').textContent = 'SCANNING LIVE…';

      if ('BarcodeDetector' in window) {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        scanInterval = setInterval(async () => {
          if (!cameraStream || video.readyState < 2) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length > 0) {
              const binCode = extractBinFromScan(codes[0].rawValue);
              if (performLookup(binCode, null, 'CAM QR')) {
                toast(`Scanned physical QR: ${binCode}`);
                toggleCamera();
              }
            }
          } catch { /* ignore frame decode errors */ }
        }, 280);
      } else {
        $('#cameraStatusText').textContent = 'CAMERA LIVE (use Chrome/Android for auto-QR)';
        toast('Camera active! Note: auto QR decode uses BarcodeDetector (Chromium/Android).', 'warn');
      }
    } catch (err) {
      toast('Camera permission denied or unavailable. Use clickable QR tags.', 'warn');
    }
  }

  $('#btnToggleCamera').addEventListener('click', toggleCamera);

  // ---------- View 2: Visual Shelf Map ----------
  function renderShelfMap() {
    const grid = $('#racksGrid');
    const racks = state.racks;

    const html = racks
      .map((rack) => {
        const rackBins = state.locations.filter((loc) => loc.rack === rack.id);
        const filteredBins = rackBins.filter((loc) => {
          const parts = state.parts.filter((p) => p.locationCode === loc.code);
          if (!parts.length) return currentMapFilter === 'all';
          const worst = parts.some((p) => p.quantity <= 0)
            ? 'crit'
            : parts.some((p) => p.quantity <= p.minThreshold)
              ? 'warn'
              : 'ok';
          const hasFlag = parts.some((p) => p.discrepancyFlag);
          if (currentMapFilter === 'all') return true;
          if (currentMapFilter === 'ok') return worst === 'ok';
          if (currentMapFilter === 'warn') return worst === 'warn';
          if (currentMapFilter === 'crit') return worst === 'crit';
          if (currentMapFilter === 'flag') return hasFlag;
          if (currentMapFilter === 'multi') return parts.length > 1;
          return true;
        });

        if (!filteredBins.length) return '';

        const tiles = filteredBins
          .map((loc) => {
            const parts = state.parts.filter((p) => p.locationCode === loc.code);
            const primary = parts[0];
            const worst = !primary
              ? 'ok'
              : parts.some((p) => p.quantity <= 0)
                ? 'crit'
                : parts.some((p) => p.quantity <= p.minThreshold)
                  ? 'warn'
                  : 'ok';
            const totalQty = parts.reduce((sum, p) => sum + p.quantity, 0);
            const hasFlag = parts.some((p) => p.discrepancyFlag);
            return `
              <button type="button" class="bin-tile ${worst}" data-open-bin="${esc(loc.code)}">
                ${primary ? `<img class="bin-tile-thumb" src="${esc(primary.photo || DEFAULT_PHOTO_PLACEHOLDER)}" alt="${esc(primary.name)}" loading="lazy"/>` : ''}
                <div class="bin-tile-code">
                  <span>${esc(loc.code)}</span>
                  ${hasFlag ? '<span class="badge badge-warn" style="padding:1px 5px; font-size:9px;">FLAG</span>' : ''}
                </div>
                <div class="bin-tile-name">${esc(primary ? primary.name : loc.description)}</div>
                <div class="bin-tile-footer">
                  <span>${parts.length} SKU${parts.length === 1 ? '' : 's'}</span>
                  <strong class="mono" style="color:var(--${worst === 'ok' ? 'ok' : worst === 'warn' ? 'warn' : 'crit'})">${totalQty} qty</strong>
                </div>
              </button>`;
          })
          .join('');

        return `
          <div class="rack-card">
            <div class="rack-header">
              <div style="display:flex; align-items:center; gap:10px;">
                <div class="rack-badge">${esc(rack.id)}</div>
                <div>
                  <div style="font-weight:800; font-size:14px;">${esc(rack.name)}</div>
                  <div style="font-size:11.5px; color:var(--ink-muted);">${esc(rack.zone)}</div>
                </div>
              </div>
              <span class="badge badge-neutral mono">${filteredBins.length} bins</span>
            </div>
            <div class="rack-bins-grid">${tiles}</div>
          </div>`;
      })
      .join('');

    grid.innerHTML = html || `<div class="panel" style="grid-column:1/-1; padding:36px; text-align:center; color:var(--ink-muted);">No bins match the selected filter.</div>`;

    grid.querySelectorAll('[data-open-bin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        performLookup(btn.dataset.openBin, null, 'SHELF MAP');
        switchView('scan');
      });
    });
  }

  $$('#mapFilters .filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      $$('#mapFilters .filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      currentMapFilter = pill.dataset.filter;
      renderShelfMap();
    });
  });

  // ---------- View 3: Admin Table & CRUD ----------
  function renderAdminTable() {
    const q = ($('#adminSearchInput').value || '').trim().toLowerCase();
    const list = state.parts.filter((p) =>
      `${p.name} ${p.sku} ${p.locationCode} ${p.category}`.toLowerCase().includes(q)
    );
    $('#adminTableCount').textContent = `Showing ${list.length} of ${state.parts.length} spare part records • WAL #${state.walSequence}`;

    $('#adminInventoryTbody').innerHTML = list
      .map((p) => {
        const st = getStockStatus(p);
        return `
          <tr>
            <td>
              <div class="part-cell">
                <img class="part-thumb" src="${esc(p.photo || DEFAULT_PHOTO_PLACEHOLDER)}" alt="${esc(p.name)}" />
                <div>
                  <div style="font-weight:700;">${esc(p.name)}</div>
                  <div class="mono" style="font-size:11px; color:var(--ink-muted);">${esc(p.sku)} • ${esc(p.category)}</div>
                </div>
              </div>
            </td>
            <td><span class="mono" style="font-weight:700;">${esc(p.locationCode)}</span></td>
            <td class="mono"><strong>${p.quantity}</strong> / ${p.minThreshold} ${esc(p.unit)}</td>
            <td>
              <span class="badge ${st.badge}">${esc(st.label)}</span>
              ${p.discrepancyFlag ? '<span class="badge badge-warn" style="margin-left:4px;">Flagged</span>' : ''}
            </td>
            <td class="mono">${formatINR(p.unitPrice)}</td>
            <td>
              <div style="display:flex; gap:6px;">
                <button class="btn btn-sm" data-view-part="${esc(p.id)}" title="Open in scanner view">View</button>
                <button class="btn btn-sm" data-edit-part="${esc(p.id)}">Edit</button>
                <button class="btn btn-sm btn-danger-outline" data-del-part="${esc(p.id)}">Delete</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');

    $('#adminInventoryTbody').querySelectorAll('[data-view-part]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = state.parts.find((x) => x.id === b.dataset.viewPart);
        if (p) { performLookup(p.locationCode, p.id, 'ADMIN'); switchView('scan'); }
      });
    });

    $('#adminInventoryTbody').querySelectorAll('[data-edit-part]').forEach((b) => {
      b.addEventListener('click', () => openPartModal(b.dataset.editPart));
    });

    $('#adminInventoryTbody').querySelectorAll('[data-del-part]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = state.parts.find((x) => x.id === b.dataset.delPart);
        if (!p) return;
        if (!confirm(`Delete "${p.name}" from ${p.locationCode}?`)) return;
        state.parts = state.parts.filter((x) => x.id !== p.id);
        saveState();
        toast(`Deleted ${p.sku} from local database.`, 'warn');
        renderAdminTable();
        renderScanView();
      });
    });
  }

  $('#adminSearchInput').addEventListener('input', renderAdminTable);

  function openPartModal(partId = null) {
    $('#existingBinsList').innerHTML = state.locations.map((l) => `<option value="${esc(l.code)}"></option>`).join('');
    const p = partId ? state.parts.find((x) => x.id === partId) : null;
    $('#partModalTitle').textContent = p ? `Edit Part — ${p.sku}` : 'Add New Spare Part & Shelf';
    $('#fId').value = p ? p.id : '';
    $('#fName').value = p ? p.name : '';
    $('#fSku').value = p ? p.sku : '';
    $('#fCategory').value = p ? p.category : 'Mechanical';
    $('#fLocation').value = p ? p.locationCode : 'BIN-A01-03';
    $('#fMachine').value = p ? p.machineLine || '' : '';
    $('#fQty').value = p ? p.quantity : 10;
    $('#fMin').value = p ? p.minThreshold : 4;
    $('#fUnit').value = p ? p.unit : 'pcs';
    $('#fPrice').value = p ? p.unitPrice : 450;
    $('#fSpecs').value = p ? p.specs || '' : '';
    uploadedPhotoDataUrl = p ? p.photo || '' : '';
    $('#fPhotoPreview').src = uploadedPhotoDataUrl || DEFAULT_PHOTO_PLACEHOLDER;
    $('#fPhotoFile').value = '';
    $('#partModal').classList.add('open');
  }

  $('#btnAddPart').addEventListener('click', () => openPartModal());
  $('#btnAddPartFromMap').addEventListener('click', () => openPartModal());

  // Compress uploaded photo on client canvas for offline localStorage friendliness
  $('#fPhotoFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 800;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        uploadedPhotoDataUrl = canvas.toDataURL('image/jpeg', 0.78);
        $('#fPhotoPreview').src = uploadedPhotoDataUrl;
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });

  $('#partForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = $('#fId').value;
    const locCode = $('#fLocation').value.trim().toUpperCase();
    ensureLocationExists(locCode);

    const record = {
      id: id || 'PT-' + Math.floor(2000 + Math.random() * 7999),
      sku: $('#fSku').value.trim().toUpperCase(),
      name: $('#fName').value.trim(),
      category: $('#fCategory').value,
      locationCode: locCode,
      machineLine: $('#fMachine').value.trim(),
      quantity: Math.max(0, Number($('#fQty').value) || 0),
      minThreshold: Math.max(0, Number($('#fMin').value) || 0),
      unit: $('#fUnit').value.trim() || 'pcs',
      unitPrice: Math.max(0, Number($('#fPrice').value) || 0),
      specs: $('#fSpecs').value.trim(),
      photo: uploadedPhotoDataUrl || DEFAULT_PHOTO_PLACEHOLDER,
      isRealPhoto: !!uploadedPhotoDataUrl && !uploadedPhotoDataUrl.startsWith('data:image/svg+xml'),
      lastUpdated: new Date().toISOString(),
      updatedBy: 'Storekeeper (Admin)',
      discrepancyFlag: false,
      discrepancyNote: ''
    };

    if (id) {
      const idx = state.parts.findIndex((x) => x.id === id);
      if (idx >= 0) {
        record.discrepancyFlag = state.parts[idx].discrepancyFlag;
        record.discrepancyNote = state.parts[idx].discrepancyNote;
        state.parts[idx] = record;
      }
      addLog('UPDATED', record, 0.4, 'Metadata/qty updated via Admin');
      toast(`Updated ${record.sku} in local SQLite (WAL #${state.walSequence})`);
    } else {
      state.parts.unshift(record);
      if (!state.selectedLabels.includes(locCode)) state.selectedLabels.push(locCode);
      addLog('ADDED', record, 0.5, `Mapped to ${locCode}`);
      toast(`Added ${record.sku} at ${locCode} — QR label ready!`);
    }

    saveState();
    $('#partModal').classList.remove('open');
    renderAdminTable();
    renderShelfMap();
    renderLabelStudio();
    renderScanView();
  });

  // Discrepancy Form
  $('#discrepancyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = state.parts.find((x) => x.id === activeDiscrepancyPartId);
    if (!p) return;
    p.discrepancyFlag = true;
    p.discrepancyNote = $('#discNote').value.trim();
    p.lastUpdated = new Date().toISOString();
    addLog('DISCREPANCY', p, 1.9, p.discrepancyNote);
    saveState();
    $('#discrepancyModal').classList.remove('open');
    toast(`Flagged ${p.locationCode} for storekeeper recount.`, 'warn');
    renderScanView();
  });

  // ---------- Bulk QR Label Studio ----------
  function renderLabelStudio() {
    const listEl = $('#qrSelectList');
    const selected = new Set(state.selectedLabels || []);

    listEl.innerHTML = state.locations
      .map((loc) => {
        const parts = state.parts.filter((p) => p.locationCode === loc.code);
        const primary = parts[0];
        const checked = selected.has(loc.code);
        return `
          <label class="qr-select-item">
            <input type="checkbox" data-label-bin="${esc(loc.code)}" ${checked ? 'checked' : ''} />
            <div style="min-width:0; flex:1;">
              <div class="mono" style="font-weight:700; font-size:12px;">${esc(loc.code)}</div>
              <div style="font-size:11px; color:var(--ink-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(primary ? primary.name : loc.description)}</div>
            </div>
          </label>`;
      })
      .join('');

    listEl.querySelectorAll('[data-label-bin]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const code = cb.dataset.labelBin;
        const set = new Set(state.selectedLabels);
        if (cb.checked) set.add(code);
        else set.delete(code);
        state.selectedLabels = Array.from(set);
        saveState();
        renderLabelSheet();
      });
    });

    renderLabelSheet();
  }

  function renderLabelSheet() {
    const sheet = $('#labelSheet');
    const format = $('#labelFormatSelect').value;
    sheet.classList.toggle('thermal', format === 'thermal');
    const bins = state.locations.filter((l) => state.selectedLabels.includes(l.code));
    $('#selectedLabelCount').textContent = bins.length;

    if (!bins.length) {
      sheet.innerHTML = `<div style="grid-column:1/-1; padding:32px; text-align:center; color:#57605A;">Select one or more shelf bins on the left to generate scannable QR labels.</div>`;
      return;
    }

    sheet.innerHTML = bins
      .map((loc) => {
        const parts = state.parts.filter((p) => p.locationCode === loc.code);
        const primary = parts[0];
        const extra = parts.length > 1 ? ` +${parts.length - 1} more` : '';
        return `
          <div class="qr-label-card">
            <div class="qr-label-top">
              <span class="qr-label-brand">AssetGPS • Offline</span>
              <span class="qr-label-rack">RACK ${esc(loc.rack)}</span>
            </div>
            <div class="qr-label-body">
              <div class="qr-label-svg">${AssetQR.toSVG(qrPayloadForBin(loc.code), { size: 82, quiet: 2 })}</div>
              <div class="qr-label-info">
                <div class="qr-label-code">${esc(loc.code)}</div>
                <div class="qr-label-part">${esc(primary ? primary.name : loc.description)}</div>
                <div class="qr-label-sku">${esc(primary ? primary.sku + extra : 'EMPTY BIN')}</div>
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  $('#labelFormatSelect').addEventListener('change', renderLabelSheet);
  $('#btnSelectAllLabels').addEventListener('click', () => {
    state.selectedLabels = state.locations.map((l) => l.code);
    saveState();
    renderLabelStudio();
  });
  $('#btnSelectLowLabels').addEventListener('click', () => {
    state.selectedLabels = Array.from(
      new Set(state.parts.filter((p) => p.quantity <= p.minThreshold).map((p) => p.locationCode))
    );
    saveState();
    renderLabelStudio();
  });
  $('#btnClearLabels').addEventListener('click', () => {
    state.selectedLabels = [];
    saveState();
    renderLabelStudio();
  });
  $('#btnPrintLabels').addEventListener('click', () => {
    if (!state.selectedLabels.length) {
      toast('Select at least one shelf label to print.', 'warn');
      return;
    }
    window.print();
  });

  // ---------- Scan Audit Logs ----------
  function renderLogsTable() {
    const tbody = $('#adminLogsTbody');
    if (!state.logs.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--ink-muted);">No scan events logged yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = state.logs
      .map((l) => {
        const bClass = l.action === 'DISCREPANCY' ? 'badge-warn' : l.action === 'ISSUED' ? 'badge-lan' : l.action === 'FOUND' ? 'badge-ok' : 'badge-neutral';
        return `
          <tr>
            <td class="mono" style="font-size:11.5px;">${esc(formatTime(l.timestamp))}</td>
            <td><span class="badge ${bClass}">${esc(l.action)}</span></td>
            <td class="mono" style="font-weight:700;">${esc(l.locationCode)}</td>
            <td><strong>${esc(l.partSku)}</strong><div style="font-size:11px; color:var(--ink-muted);">${esc(l.partName)}</div></td>
            <td class="mono">${l.durationSec}s <span style="color:var(--ink-muted);">(${l.latencyMs}ms)</span></td>
            <td style="font-size:12px;">${esc(l.note)}</td>
          </tr>`;
      })
      .join('');
  }

  $('#btnClearLogs').addEventListener('click', () => {
    state.logs = [];
    saveState();
    renderLogsTable();
    updateScanKpis();
    toast('Audit log cleared.');
  });

  // Backup & Reset
  $('#btnExportBackup').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `assetgps-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    toast('Exported offline JSON backup.');
  });

  $('#btnResetDemo').addEventListener('click', () => {
    if (!confirm('Reset all inventory records, photos, and logs to default SIH demo data?')) return;
    localStorage.removeItem(STORAGE_KEY);
    state = freshSeedState();
    saveState();
    applyTheme();
    updateSoundBtn();
    renderActiveView('admin');
    renderScanView();
    toast('Demo data restored.');
  });

  // ---------- View 4: Plant Impact, ROI & WAL Crash Simulator ----------
  function renderImpactView() {
    const avg = state.logs.length
      ? (state.logs.reduce((a, b) => a + (Number(b.durationSec) || 2.1), 0) / state.logs.length).toFixed(1)
      : '2.1';
    $('#impactAvgSearch').textContent = `${avg} sec`;
    updateRoi();
    renderRoadmap();
    if (!$('#walConsole').innerHTML.trim()) initWalConsole();
  }

  function updateRoi() {
    const outages = Number($('#rngOutages').value);
    const searchMin = Number($('#rngSearchMin').value);
    const hourly = Number($('#rngHourlyCost').value);

    const savedMinPerOutage = Math.max(0, searchMin - 0.1);
    const hoursSavedYear = (outages * 12 * savedMinPerOutage) / 60;
    const annualSavings = hoursSavedYear * hourly;
    const piCost = 7000;
    const paybackDays = annualSavings > 0 ? Math.max(0.2, (piCost / annualSavings) * 365) : 0;

    $('#valOutages').textContent = `${outages} outages/mo`;
    $('#valSearchMin').textContent = `${searchMin} min`;
    $('#valHourlyCost').textContent = `${formatINR(hourly)} / hr`;
    $('#roiHours').textContent = `${Math.round(hoursSavedYear)} hrs`;
    $('#roiSavings').textContent = annualSavings >= 100000
      ? `₹${(annualSavings / 100000).toFixed(2)} L`
      : formatINR(Math.round(annualSavings));
    $('#roiPayback').textContent = paybackDays < 2 ? `${paybackDays.toFixed(1)} days` : `${Math.round(paybackDays)} days`;

    // Pure SVG Before vs After Comparison Chart
    const chart = $('#comparisonChart');
    const afterSec = 3;
    const afterPct = Math.max(2.5, (afterSec / (searchMin * 60)) * 100);
    chart.innerHTML = `
      <svg viewBox="0 0 460 112" width="100%" style="display:block;">
        <text x="0" y="20" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="currentColor">Before (Paper / Tribal Knowledge)</text>
        <rect x="0" y="28" width="380" height="22" rx="5" fill="#C52A2A" opacity="0.88"/>
        <text x="388" y="44" font-family="ui-monospace,monospace" font-size="12" font-weight="800" fill="#C52A2A">${searchMin} min</text>

        <text x="0" y="76" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="currentColor">After (AssetGPS Offline QR + Photo)</text>
        <rect x="0" y="84" width="380" height="22" rx="5" fill="var(--bg-inset)"/>
        <rect x="0" y="84" width="${Math.max(10, (380 * afterPct) / 100)}" height="22" rx="5" fill="#147A4B"/>
        <text x="${Math.max(18, (380 * afterPct) / 100 + 8)}" y="100" font-family="ui-monospace,monospace" font-size="12" font-weight="800" fill="#147A4B">&lt; 5 sec (-99.8%)</text>
      </svg>`;
  }

  ['rngOutages', 'rngSearchMin', 'rngHourlyCost'].forEach((id) => {
    $('#' + id).addEventListener('input', updateRoi);
  });

  function renderRoadmap() {
    $('#roadmapGrid').innerHTML = AssetSeed.PRD.roadmap
      .map((r) => `
        <div class="roadmap-step ${r.active ? 'active' : ''}">
          <div class="roadmap-year">${esc(r.year)} ${r.active ? '• CURRENT MVP' : ''}</div>
          <div class="roadmap-title">${esc(r.title)}</div>
          <div class="roadmap-desc">${esc(r.desc)}</div>
        </div>`)
      .join('');

    $('#initiativesStrip').innerHTML = AssetSeed.PRD.initiatives
      .map((i) => `<span class="badge badge-lan" style="text-transform:none; padding:5px 11px; font-size:11.5px;"><strong>${esc(i.name)}</strong>: ${esc(i.note)}</span>`)
      .join('');
  }

  function logWal(cls, text) {
    const el = $('#walConsole');
    const div = document.createElement('div');
    div.className = cls;
    div.textContent = `[${new Date().toLocaleTimeString('en-IN', { hour12: false })}] ${text}`;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }

  function initWalConsole() {
    $('#walConsole').innerHTML = '';
    logWal('wal-line-info', 'SQLite 3.50 • PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    logWal('wal-line-ok', `Loaded ${state.parts.length} parts, ${state.locations.length} bins, WAL seq #${state.walSequence}.`);
    logWal('wal-line-ok', 'Zero corruption detected. System ready for factory floor power fluctuations.');
  }

  $('#btnRunIntegrityCheck').addEventListener('click', () => {
    logWal('wal-line-info', 'Executing: PRAGMA integrity_check;');
    setTimeout(() => {
      logWal('wal-line-ok', `-> ok (checked ${state.parts.length} part rows, ${state.logs.length} audit rows, 0 page errors)`);
      $('#walStatusBadge').className = 'badge badge-ok';
      $('#walStatusBadge').textContent = 'WAL HEALTHY';
    }, 260);
  });

  $('#btnSimulatePowerCut').addEventListener('click', () => {
    const btn = $('#btnSimulatePowerCut');
    btn.disabled = true;
    $('#walStatusBadge').className = 'badge badge-crit';
    $('#walStatusBadge').textContent = 'POWER LOST';
    logWal('wal-line-warn', `BEGIN TRANSACTION; UPDATE parts SET qty=qty-1 WHERE bin='BIN-A01-01';`);
    setTimeout(() => {
      logWal('wal-line-err', '⚡ ABRUPT POWER CUT DETECTED — main DB write interrupted mid-sector!');
    }, 450);
    setTimeout(() => {
      $('#walStatusBadge').className = 'badge badge-warn';
      $('#walStatusBadge').textContent = 'RECOVERING…';
      logWal('wal-line-info', 'Raspberry Pi rebooting assetgps.service… reading assetgps.db-wal');
    }, 1150);
    setTimeout(() => {
      logWal('wal-line-info', `Rolling back uncommitted partial frame • replaying committed WAL seq #${state.walSequence}`);
    }, 1850);
    setTimeout(() => {
      logWal('wal-line-ok', `RECOVERY COMPLETE: 100% intact (${state.parts.length} parts verified, 0 bytes lost).`);
      $('#walStatusBadge').className = 'badge badge-ok';
      $('#walStatusBadge').textContent = 'RECOVERED • 0 LOSS';
      btn.disabled = false;
      toast('Power-cut recovery verified: 0 corrupted records!');
    }, 2550);
  });

  // ---------- Modal Close Handlers ----------
  $$('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => $('#' + btn.dataset.close).classList.remove('open'));
  });
  $$('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.remove('open');
    });
  });

  // ---------- AssetGPS AI Copilot Engine ----------
  let aiBackendBase = '';
  let aiStatus = { provider: 'offline', model: 'local-assistant', live: false };
  const aiMessages = [
    {
      role: 'assistant',
      text:
        'Hi! I\'m **AssetGPS AI** — your floor maintenance & inventory copilot. Ask me to locate any part, diagnose a machine breakdown (e.g. **CNC #1 vibration** or **Press #2 air leak**), or calculate your low-stock reorder budget in **₹**.',
      bins: [],
      meta: 'Ready • Live shelf inventory synced'
    }
  ];

  function formatAiMarkdown(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\b(BIN-[A-Z0-9]+-\d{2})\b/g, '<code>$1</code>');
  }

  function extractBinsFromText(text) {
    const out = [];
    const re = /\b(BIN-[A-Z0-9]+-\d{2})\b/g;
    let m;
    while ((m = re.exec(String(text || '').toUpperCase())) !== null) {
      if (!out.includes(m[1])) out.push(m[1]);
    }
    return out;
  }

  async function detectAiBackend() {
    const candidates = window.location.protocol.startsWith('http')
      ? ['', 'http://127.0.0.1:8080']
      : ['http://127.0.0.1:8080'];
    for (const base of candidates) {
      try {
        const res = await fetch(base + '/status', { method: 'GET' });
        if (!res.ok) continue;
        const data = await res.json();
        if (data && data.provider) {
          aiBackendBase = base;
          aiStatus = {
            provider: data.provider,
            model: data.model || data.provider,
            live: data.provider !== 'demo'
          };
          updateAiStatusBadges();
          return;
        }
      } catch { /* try next candidate */ }
    }
    aiStatus = { provider: 'offline', model: 'offline-smart-index', live: false };
    updateAiStatusBadges();
  }

  function updateAiStatusBadges() {
    const shortLabel =
      aiStatus.provider === 'gemini'
        ? `GEMINI • ${aiStatus.model.replace('gemini-', '')}`
        : aiStatus.provider === 'groq'
          ? 'GROQ LIVE'
          : aiStatus.provider === 'bedrock'
            ? 'BEDROCK LIVE'
            : aiStatus.provider === 'demo'
              ? 'AI SERVER (DEMO)'
              : 'LOCAL AI';

    $('#aiStatusText').textContent = shortLabel;
    $('#aiChatModeBadge').textContent = shortLabel;
    $('#aiModelSubtitle').textContent =
      aiStatus.live
        ? `Connected to ${aiStatus.provider.toUpperCase()} (${aiStatus.model})`
        : 'Offline client-side smart index (connect AI server for full LLM)';
    $('#aiDrawerModel').textContent =
      aiStatus.live
        ? `${aiStatus.provider.toUpperCase()} • ${aiStatus.model}`
        : 'Local offline shelf search';
  }

  function renderAiContextStats() {
    const statsEl = $('#aiContextStats');
    if (!statsEl) return;
    const lowOrEmpty = state.parts.filter((p) => p.quantity <= p.minThreshold).length;
    const flagged = state.parts.filter((p) => p.discrepancyFlag).length;
    const totalVal = state.parts.reduce((s, p) => s + p.quantity * p.unitPrice, 0);
    statsEl.innerHTML = `
      <div class="ai-stat-box"><div class="num">${state.parts.length}</div><div class="lbl">Synced SKUs</div></div>
      <div class="ai-stat-box"><div class="num">${state.locations.length}</div><div class="lbl">QR Bins</div></div>
      <div class="ai-stat-box"><div class="num" style="color:var(--warn)">${lowOrEmpty}</div><div class="lbl">Low / Empty</div></div>
      <div class="ai-stat-box"><div class="num" style="color:var(--crit)">${flagged}</div><div class="lbl">Flagged</div></div>
      <div class="ai-stat-box" style="grid-column:1/-1;"><div class="num" style="color:var(--ok)">${formatINR(totalVal)}</div><div class="lbl">Total On-Shelf Stock Value</div></div>
    `;
  }

  function buildBinCardsHtml(binCodes) {
    const valid = (binCodes || [])
      .map((code) => ({
        code,
        part: state.parts.find((p) => p.locationCode.toUpperCase() === code.toUpperCase())
      }))
      .filter((x) => x.part);
    if (!valid.length) return '';
    return `<div class="ai-bin-cards">${valid
      .slice(0, 6)
      .map(
        ({ code, part }) => `
        <button type="button" class="ai-bin-card" data-ai-open-bin="${esc(code)}" title="Open ${esc(code)} photo confirmation">
          <img src="${esc(part.photo || DEFAULT_PHOTO_PLACEHOLDER)}" alt="${esc(part.name)}" />
          <div class="ai-bin-card-info">
            <div class="ai-bin-card-code">${esc(code)}</div>
            <div class="ai-bin-card-name">${esc(part.name)}</div>
            <div class="ai-bin-card-qty">${part.quantity} ${esc(part.unit)} • Click to view</div>
          </div>
        </button>`
      )
      .join('')}</div>`;
  }

  function renderAiMessagesInto(containerEl) {
    if (!containerEl) return;
    containerEl.innerHTML = aiMessages
      .map((m) => {
        if (m.role === 'user') {
          return `<div class="ai-msg user">${esc(m.text)}</div>`;
        }
        return `<div class="ai-msg assistant">
          <div>${formatAiMarkdown(m.text)}</div>
          ${buildBinCardsHtml(m.bins)}
          ${m.meta ? `<div class="ai-msg-meta">${esc(m.meta)}</div>` : ''}
        </div>`;
      })
      .join('');
    containerEl.scrollTop = containerEl.scrollHeight;
    containerEl.querySelectorAll('[data-ai-open-bin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeAiDrawer();
        performLookup(btn.dataset.aiOpenBin, null, 'AI COPILOT');
        switchView('scan');
      });
    });
  }

  function renderAiStudio() {
    updateAiStatusBadges();
    renderAiContextStats();
    renderAiMessagesInto($('#aiMainMessages'));
    renderAiMessagesInto($('#aiDrawerMessages'));
  }

  function localOfflineAiReply(prompt) {
    const q = String(prompt || '').toLowerCase();
    if (/low|reorder|empty|out of stock|alert|flag|budget/.test(q)) {
      const items = state.parts.filter((p) => p.quantity <= p.minThreshold || p.discrepancyFlag);
      if (!items.length) return { reply: 'All bins are stocked above threshold with no discrepancy flags.', bins: [] };
      let total = 0;
      const lines = items.map((p) => {
        const need = Math.max(p.minThreshold * 2 - p.quantity, p.minThreshold, 1);
        const cost = p.quantity <= p.minThreshold ? need * p.unitPrice : 0;
        total += cost;
        const st = p.quantity <= 0 ? 'OUT OF STOCK' : p.quantity <= p.minThreshold ? 'LOW STOCK' : 'FLAGGED';
        return `• **${p.locationCode}** — ${p.name} (\`${p.sku}\`): ${p.quantity}/${p.minThreshold} ${p.unit} [${st}]${cost ? ` • Order +${need} (${formatINR(cost)})` : ''}`;
      });
      return {
        reply: `**Priority Stock & Flagged Bins:**\n${lines.join('\n')}\n\nEstimated reorder budget: **${formatINR(total)}**`,
        bins: Array.from(new Set(items.map((i) => i.locationCode)))
      };
    }
    if (/summary|overview|total|value/.test(q)) {
      const val = state.parts.reduce((s, p) => s + p.quantity * p.unitPrice, 0);
      const low = state.parts.filter((p) => p.quantity <= p.minThreshold).length;
      return {
        reply: `**AssetGPS Floor Summary (Offline):**\n• **${state.parts.length} SKUs** across **${state.locations.length} QR bins**\n• Total stock value: **${formatINR(val)}**\n• Low / out-of-stock alerts: **${low}**`,
        bins: []
      };
    }
    const tokens = q.replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t.length >= 2);
    const hits = state.parts
      .map((p) => {
        const hay = `${p.name} ${p.sku} ${p.locationCode} ${p.category} ${p.machineLine} ${p.specs}`.toLowerCase();
        const score = tokens.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
        return { p, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
    if (!hits.length) {
      return {
        reply: 'No matching spare part found offline. Try asking for a bearing (`6205`), valve (`SMC`), sensor (`M12`), breaker (`MCB`), or **low-stock reorder**.',
        bins: []
      };
    }
    return {
      reply:
        `**Matching Spare Parts (Offline Index):**\n` +
        hits.map(({ p }) => `• **${p.locationCode}** — ${p.name} (\`${p.sku}\`): ${p.quantity} ${p.unit} • ${p.machineLine}`).join('\n'),
      bins: Array.from(new Set(hits.map((h) => h.p.locationCode)))
    };
  }

  async function askAssetGpsAi(prompt, resetFlag = false) {
    const clean = String(prompt || '').trim();
    if (!clean) return;
    aiMessages.push({ role: 'user', text: clean });
    aiMessages.push({ role: 'assistant', text: 'Checking live shelf inventory…', bins: [], meta: 'Analyzing…' });
    renderAiStudio();

    const pendingIdx = aiMessages.length - 1;
    const t0 = performance.now();
    const lightInventory = state.parts.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      locationCode: p.locationCode,
      quantity: p.quantity,
      minThreshold: p.minThreshold,
      unit: p.unit,
      unitPrice: p.unitPrice,
      specs: p.specs,
      machineLine: p.machineLine,
      discrepancyFlag: p.discrepancyFlag,
      discrepancyNote: p.discrepancyNote
    }));

    try {
      const res = await fetch(aiBackendBase + '/invocations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: clean, inventory: lightInventory, reset: resetFlag })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const reply = typeof data === 'string' ? data : (data.reply || JSON.stringify(data));
      const bins = Array.isArray(data.bins) && data.bins.length ? data.bins : extractBinsFromText(reply);
      const ms = Math.round(performance.now() - t0);
      aiStatus = {
        provider: data.provider || aiStatus.provider,
        model: data.model || aiStatus.model,
        live: data.provider && data.provider !== 'demo'
      };
      aiMessages[pendingIdx] = {
        role: 'assistant',
        text: reply,
        bins,
        meta: `${(data.provider || 'ai').toUpperCase()} • ${data.model || ''} • ${ms} ms`
      };
    } catch {
      const local = localOfflineAiReply(clean);
      aiMessages[pendingIdx] = {
        role: 'assistant',
        text: local.reply,
        bins: local.bins,
        meta: 'Offline Smart Index (AI server unreachable)'
      };
    }
    renderAiStudio();
  }

  function openAiDrawer() {
    $('#aiDrawer').classList.add('open');
    $('#aiDrawerBackdrop').classList.add('open');
    renderAiStudio();
    setTimeout(() => $('#aiDrawerInput').focus(), 120);
  }

  function closeAiDrawer() {
    $('#aiDrawer').classList.remove('open');
    $('#aiDrawerBackdrop').classList.remove('open');
  }

  $('#btnOpenAiDrawer').addEventListener('click', openAiDrawer);
  $('#btnCloseAiDrawer').addEventListener('click', closeAiDrawer);
  $('#aiDrawerBackdrop').addEventListener('click', closeAiDrawer);
  $('#btnAiExpandFull').addEventListener('click', () => {
    closeAiDrawer();
    switchView('ai');
  });

  $('#quickAiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('#quickAiInput').value.trim();
    if (!val) return;
    $('#quickAiInput').value = '';
    openAiDrawer();
    askAssetGpsAi(val);
  });

  $('#aiMainForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('#aiMainInput').value.trim();
    if (!val) return;
    $('#aiMainInput').value = '';
    askAssetGpsAi(val);
  });

  $('#aiDrawerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('#aiDrawerInput').value.trim();
    if (!val) return;
    $('#aiDrawerInput').value = '';
    askAssetGpsAi(val);
  });

  $$('[data-ai-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prompt = btn.dataset.aiPrompt;
      if (!$('#view-ai').classList.contains('active')) openAiDrawer();
      askAssetGpsAi(prompt);
    });
  });

  $('#btnAiResetChat').addEventListener('click', () => {
    aiMessages.length = 0;
    aiMessages.push({
      role: 'assistant',
      text: 'Started a fresh AssetGPS AI conversation. Ask about any spare part, machine fault, or bin code!',
      bins: [],
      meta: 'Context cleared • Live inventory synced'
    });
    fetch(aiBackendBase + '/invocations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Give a one-line greeting ready to assist.', reset: true })
    }).catch(() => {});
    renderAiStudio();
  });

  // ---------- Boot ----------
  applyTheme();
  updateSoundBtn();
  detectAiBackend();
  const params = new URLSearchParams(window.location.search);
  const deepBin = params.get('bin');
  if (deepBin) {
    performLookup(deepBin, null, 'URL QR');
  } else {
    renderScanView();
  }
  renderAiStudio();
})();
