// ─── State ───────────────────────────────────────────────────────────────────
let currentView = 'home';
let currentPlantId = null;
let selectedFreq = 3;
let swReg = null;
let pendingPhotoPlantId = null;

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await openDB();
  setupNav();
  setupForm();
  setupPhotoInput();
  setupLightbox();
  await registerSW();
  await checkReminders();
  renderHome();
  renderPlantsList();
  showInstallBanner();
});

// ─── Service Worker ───────────────────────────────────────────────────────────
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    swReg = await navigator.serviceWorker.register('./sw.js');
  } catch (e) {
    console.warn('SW registration failed', e);
  }
}

// ─── Notifications ────────────────────────────────────────────────────────────
async function requestNotifPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  const perm = await Notification.requestPermission();
  return perm === 'granted';
}

async function showNotif(title, body, tag) {
  const granted = await requestNotifPermission();
  if (!granted) return;
  if (swReg) {
    swReg.showNotification(title, { body, tag, icon: './icon.svg', badge: './icon.svg' });
  } else {
    new Notification(title, { body, tag });
  }
}

async function checkReminders() {
  const plants = await dbGetAll('plants');
  const today = todayStr();
  for (const p of plants) {
    // Planting reminder
    if (p.plannedDate && !p.plantedDate && p.plannedDate <= today) {
      const label = p.plannedDate === today ? 'Today' : 'overdue';
      await showNotif(
        `Time to plant: ${p.name}`,
        `${p.variety ? p.variety + ' ' : ''}planned for ${fmt(p.plannedDate)} (${label})`,
        `plant-${p.id}`
      );
    }
    // Watering reminder
    if (p.plantedDate && p.wateringFreq && p.lastWatered) {
      const nextWater = addDays(p.lastWatered, p.wateringFreq);
      if (nextWater <= today) {
        const daysLate = daysBetween(nextWater, today);
        const suffix = daysLate > 0 ? ` (${daysLate}d overdue)` : ' (today)';
        await showNotif(
          `Water ${p.name}${suffix}`,
          `Last watered ${fmt(p.lastWatered)} · every ${p.wateringFreq} day${p.wateringFreq > 1 ? 's' : ''}`,
          `water-${p.id}`
        );
      }
    }
  }
}

// ─── Install Banner ───────────────────────────────────────────────────────────
function showInstallBanner() {
  const isInstalled = window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
  if (isInstalled) return;
  if (sessionStorage.getItem('banner-dismissed')) return;
  document.getElementById('install-banner').classList.remove('hidden');
  document.getElementById('dismiss-banner').addEventListener('click', () => {
    document.getElementById('install-banner').classList.add('hidden');
    sessionStorage.setItem('banner-dismissed', '1');
  });
}

// ─── Navigation ───────────────────────────────────────────────────────────────
function setupNav() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.view;
      if (v === 'add-plant') {
        openAddPlant();
      } else {
        showView(v);
      }
    });
  });
  document.getElementById('detail-back').addEventListener('click', () => {
    showView('plants');
  });
}

function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + name).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const navBtn = document.querySelector(`.nav-btn[data-view="${name}"]`);
  if (navBtn) navBtn.classList.add('active');
  currentView = name;
  if (name === 'home') renderHome();
  if (name === 'plants') renderPlantsList();
}

// ─── Home View ────────────────────────────────────────────────────────────────
async function renderHome() {
  const el = document.getElementById('home-date');
  el.textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const plants = await dbGetAll('plants');
  const today = todayStr();
  const container = document.getElementById('home-content');
  let html = '';

  // Watering alerts
  const needsWater = plants.filter(p => {
    if (!p.plantedDate || !p.wateringFreq) return false;
    const next = p.lastWatered ? addDays(p.lastWatered, p.wateringFreq) : p.plantedDate;
    return next <= today;
  });

  // Planting reminders
  const needsPlanting = plants.filter(p => !p.plantedDate && p.plannedDate && p.plannedDate <= today);

  // Upcoming planting (within 7 days)
  const upcoming = plants.filter(p => {
    if (p.plantedDate || !p.plannedDate) return false;
    const diff = daysBetween(today, p.plannedDate);
    return diff > 0 && diff <= 7;
  });

  if (!plants.length) {
    html += `<div class="empty-state">
      <div class="empty-icon">🌱</div>
      <p>No plants yet.<br>Tap <strong>Add</strong> to get started!</p>
    </div>`;
  } else {
    if (needsWater.length || needsPlanting.length) {
      html += `<div class="section-title">Needs Attention</div>`;
      for (const p of needsPlanting) {
        const days = daysBetween(p.plannedDate, today);
        const label = days === 0 ? 'Today!' : `${days}d overdue`;
        html += alertCard(p, '🌱', `Plant now — ${label}`, 'overdue', 'plant', 'Mark Planted');
      }
      for (const p of needsWater) {
        const next = p.lastWatered ? addDays(p.lastWatered, p.wateringFreq) : p.plantedDate;
        const daysLate = daysBetween(next, today);
        const label = daysLate === 0 ? 'Due today' : `${daysLate}d overdue`;
        const isOver = daysLate > 0;
        html += alertCard(p, '💧', `Water — ${label}`, isOver ? 'overdue' : 'water', 'water', 'Water Now');
      }
    }

    if (upcoming.length) {
      html += `<div class="section-title">Coming Up</div>`;
      for (const p of upcoming) {
        const days = daysBetween(today, p.plannedDate);
        html += alertCard(p, '📅', `Plant in ${days} day${days > 1 ? 's' : ''} (${fmt(p.plannedDate)})`, 'upcoming', null, null);
      }
    }

    // Stats
    const planted = plants.filter(p => p.plantedDate).length;
    html += `<div class="section-title">Overview</div>
      <div class="stat-row">
        <div class="stat-box"><div class="stat-val">${plants.length}</div><div class="stat-label">Plants Tracked</div></div>
        <div class="stat-box"><div class="stat-val">${planted}</div><div class="stat-label">In the Ground</div></div>
        <div class="stat-box"><div class="stat-val">${needsWater.length}</div><div class="stat-label">Need Water</div></div>
        <div class="stat-box"><div class="stat-val">${needsPlanting.length}</div><div class="stat-label">Ready to Plant</div></div>
      </div>`;

    // Recent plants
    const recent = [...plants].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 3);
    html += `<div class="section-title">Recent Plants</div>`;
    for (const p of recent) {
      html += await plantItemHTML(p);
    }
  }

  container.innerHTML = html;
  bindHomeActions(container, needsWater, needsPlanting);
  bindPlantItems(container);
}

function alertCard(p, icon, sub, cls, actionType, actionLabel) {
  const action = actionType
    ? `<button class="alert-action" data-id="${p.id}" data-action="${actionType}">${actionLabel}</button>`
    : '';
  return `<div class="alert-card ${cls}" data-plant-id="${p.id}">
    <div class="alert-icon">${icon}</div>
    <div class="alert-info">
      <div class="alert-name">${esc(p.name)}${p.variety ? ' <span style="font-weight:400;font-size:13px">· ' + esc(p.variety) + '</span>' : ''}</div>
      <div class="alert-sub">${sub}</div>
    </div>
    ${action}
  </div>`;
}

function bindHomeActions(container, needsWater, needsPlanting) {
  container.querySelectorAll('[data-action="water"]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const id = Number(btn.dataset.id);
      await logWatering(id);
      renderHome();
    });
  });
  container.querySelectorAll('[data-action="plant"]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const id = Number(btn.dataset.id);
      const plant = await dbGet('plants', id);
      plant.plantedDate = todayStr();
      await dbPut('plants', plant);
      toast('Marked as planted!');
      renderHome();
    });
  });
  // Tap card to open detail
  container.querySelectorAll('.alert-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = Number(card.dataset.plantId);
      if (id) openPlantDetail(id);
    });
  });
}

// ─── Plants List ──────────────────────────────────────────────────────────────
async function renderPlantsList() {
  const plants = await dbGetAll('plants');
  const count = document.getElementById('plants-count');
  count.textContent = `${plants.length} plant${plants.length !== 1 ? 's' : ''}`;

  const list = document.getElementById('plants-list');
  if (!plants.length) {
    list.innerHTML = `<div class="empty-state">
      <div class="empty-icon">🌿</div>
      <p>No plants yet.<br>Tap <strong>Add</strong> below to start tracking.</p>
    </div>`;
    return;
  }

  const sorted = [...plants].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  let html = '';
  for (const p of sorted) {
    html += await plantItemHTML(p);
  }
  list.innerHTML = html;
  bindPlantItems(list);
}

async function plantItemHTML(p) {
  const today = todayStr();
  const photos = await dbGetAll('photos', 'plantId', p.id);
  let thumb = '🌱';
  let thumbImg = '';
  if (photos.length) {
    const last = photos[photos.length - 1];
    const url = URL.createObjectURL(last.blob);
    thumbImg = `<img src="${url}" alt="photo">`;
  }

  const badge = getStatusBadge(p, today);

  return `<div class="plant-item" data-plant-id="${p.id}">
    <div class="plant-thumb">${thumbImg || thumb}</div>
    <div class="plant-info">
      <div class="plant-name">${esc(p.name)}</div>
      ${p.variety ? `<div class="plant-variety">${esc(p.variety)}</div>` : ''}
      <div class="plant-status">${badge}</div>
    </div>
    <span style="color:#ccc;font-size:20px">›</span>
  </div>`;
}

function getStatusBadge(p, today) {
  if (!p.plantedDate) {
    if (p.plannedDate && p.plannedDate <= today) return `<span class="status-badge badge-water">Ready to plant</span>`;
    if (p.plannedDate) return `<span class="status-badge badge-planned">Plant ${fmt(p.plannedDate)}</span>`;
    return `<span class="status-badge badge-pending">Not planted</span>`;
  }
  if (!p.wateringFreq) return `<span class="status-badge badge-ok">Growing</span>`;
  const next = p.lastWatered ? addDays(p.lastWatered, p.wateringFreq) : p.plantedDate;
  if (next < today) return `<span class="status-badge badge-overdue">Needs water</span>`;
  if (next === today) return `<span class="status-badge badge-water">Water today</span>`;
  return `<span class="status-badge badge-ok">Watered ✓</span>`;
}

function bindPlantItems(container) {
  container.querySelectorAll('.plant-item').forEach(item => {
    item.addEventListener('click', () => openPlantDetail(Number(item.dataset.plantId)));
  });
}

// ─── Plant Detail ─────────────────────────────────────────────────────────────
async function openPlantDetail(id) {
  currentPlantId = id;
  showView('plant-detail');
  await renderDetail(id);
}

async function renderDetail(id) {
  const p = await dbGet('plants', id);
  if (!p) return;
  const today = todayStr();
  const photos = await dbGetAll('photos', 'plantId', id);
  const waterLogs = await dbGetAll('waterLogs', 'plantId', id);
  const recentWater = waterLogs.sort((a, b) => b.wateredAt.localeCompare(a.wateredAt)).slice(0, 5);

  // Hero
  document.getElementById('detail-title-area').innerHTML = `
    <div class="detail-title">${esc(p.name)}</div>
    ${p.variety ? `<div class="detail-variety">${esc(p.variety)}</div>` : ''}
    ${p.location ? `<div class="detail-location">📍 ${esc(p.location)}</div>` : ''}
  `;

  // Next water info
  let nextWaterLabel = '';
  if (p.plantedDate && p.wateringFreq) {
    const next = p.lastWatered ? addDays(p.lastWatered, p.wateringFreq) : p.plantedDate;
    const diff = daysBetween(today, next);
    if (diff < 0) nextWaterLabel = `<span style="color:var(--danger)">Overdue by ${Math.abs(diff)}d</span>`;
    else if (diff === 0) nextWaterLabel = `<span style="color:var(--warning)">Due today</span>`;
    else nextWaterLabel = `<span style="color:var(--safe)">In ${diff} day${diff > 1 ? 's' : ''}</span>`;
  }

  let html = '';

  // Action buttons
  const showWaterBtn = p.plantedDate && p.wateringFreq;
  html += `<div class="detail-actions">
    ${showWaterBtn ? `<button class="btn btn-primary" id="btn-water-now">💧 Water Now</button>` : ''}
    <button class="btn btn-secondary" id="btn-edit-plant">✏️ Edit</button>
  </div>`;

  // Stats
  const planted = p.plantedDate ? `${fmt(p.plantedDate)}\n(${daysBetween(p.plantedDate, today)}d ago)` : '—';
  html += `<div class="stat-row">
    <div class="stat-box">
      <div class="stat-val" style="font-size:14px">${p.plantedDate ? fmt(p.plantedDate) : '—'}</div>
      <div class="stat-label">Planted</div>
    </div>
    <div class="stat-box">
      <div class="stat-val" style="font-size:14px">${p.plantedDate ? daysBetween(p.plantedDate, today) + 'd' : '—'}</div>
      <div class="stat-label">Days Growing</div>
    </div>
    <div class="stat-box">
      <div class="stat-val" style="font-size:14px">${waterLogs.length}</div>
      <div class="stat-label">Times Watered</div>
    </div>
    <div class="stat-box">
      <div class="stat-val" style="font-size:14px">${nextWaterLabel || '—'}</div>
      <div class="stat-label">Next Water</div>
    </div>
  </div>`;

  if (p.plannedDate && !p.plantedDate) {
    html += `<div class="section-title">Planting Plan</div>
      <div class="card-sm" style="font-size:14px;color:var(--text)">
        Planned for <strong>${fmt(p.plannedDate)}</strong>
        <button class="btn btn-primary" style="margin-top:10px;width:100%;padding:12px" id="btn-mark-planted">Mark as Planted Today</button>
      </div>`;
  }

  if (p.notes) {
    html += `<div class="section-title">Notes</div>
      <div class="card-sm" style="font-size:14px;color:var(--text);white-space:pre-wrap">${esc(p.notes)}</div>`;
  }

  // Photos
  html += `<div class="section-title">Progress Photos</div>
    <div class="photo-grid" id="photo-grid">`;
  for (const ph of photos.sort((a, b) => a.takenAt.localeCompare(b.takenAt))) {
    const url = URL.createObjectURL(ph.blob);
    html += `<div class="photo-item" data-photo-id="${ph.id}" data-url="${url}">
      <img src="${url}" alt="Progress photo">
      <div class="photo-date">${fmt(ph.takenAt)}</div>
      <button class="photo-delete" data-pid="${ph.id}" title="Delete photo">✕</button>
    </div>`;
  }
  html += `<div class="add-photo-btn" id="add-photo-btn"><span>📷</span>Add Photo</div>
    </div>`;

  // Watering log
  if (recentWater.length) {
    html += `<div class="section-title">Watering Log</div>
      <div class="card-sm">`;
    for (const w of recentWater) {
      html += `<div class="water-entry">
        <span>💧 ${fmt(w.wateredAt)}</span>
        <span style="color:var(--text-light);font-size:12px">${relativeDay(w.wateredAt)}</span>
      </div>`;
    }
    if (waterLogs.length > 5) {
      html += `<div style="text-align:center;font-size:12px;color:var(--text-light);padding-top:6px">+${waterLogs.length - 5} more entries</div>`;
    }
    html += `</div>`;
  }

  // Delete
  html += `<div style="padding:16px;margin-top:8px">
    <button class="btn btn-danger btn-full" id="btn-delete-plant" style="margin:0;width:100%">Delete Plant</button>
  </div>`;

  document.getElementById('detail-content').innerHTML = html;

  // Bind events
  document.getElementById('btn-edit-plant').addEventListener('click', () => openEditPlant(p));

  const waterBtn = document.getElementById('btn-water-now');
  if (waterBtn) {
    waterBtn.addEventListener('click', async () => {
      await logWatering(id);
      renderDetail(id);
    });
  }

  const markPlanted = document.getElementById('btn-mark-planted');
  if (markPlanted) {
    markPlanted.addEventListener('click', async () => {
      p.plantedDate = todayStr();
      await dbPut('plants', p);
      toast('Marked as planted!');
      renderDetail(id);
    });
  }

  document.getElementById('add-photo-btn').addEventListener('click', () => {
    pendingPhotoPlantId = id;
    document.getElementById('photo-input').click();
  });

  document.querySelectorAll('.photo-delete').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      await dbDelete('photos', Number(btn.dataset.pid));
      renderDetail(id);
    });
  });

  document.querySelectorAll('.photo-item').forEach(item => {
    item.addEventListener('click', e => {
      if (e.target.classList.contains('photo-delete')) return;
      openLightbox(item.dataset.url);
    });
  });

  document.getElementById('btn-delete-plant').addEventListener('click', async () => {
    if (!confirm(`Delete ${p.name}? This cannot be undone.`)) return;
    await dbDelete('plants', id);
    await dbDeleteByIndex('photos', 'plantId', id);
    await dbDeleteByIndex('waterLogs', 'plantId', id);
    toast('Plant deleted');
    showView('plants');
  });
}

async function logWatering(id) {
  const plant = await dbGet('plants', id);
  const today = todayStr();
  await dbPut('waterLogs', { plantId: id, wateredAt: today });
  plant.lastWatered = today;
  await dbPut('plants', plant);
  toast('Watering logged!');
}

// ─── Add / Edit Plant Form ────────────────────────────────────────────────────
function setupForm() {
  document.getElementById('freq-selector').addEventListener('click', e => {
    const btn = e.target.closest('.freq-btn');
    if (!btn) return;
    document.querySelectorAll('.freq-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedFreq = Number(btn.dataset.days);
  });

  document.getElementById('plant-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = document.getElementById('plant-id').value;
    const existing = id ? await dbGet('plants', Number(id)) : null;

    const plant = {
      ...(existing || {}),
      name: document.getElementById('f-name').value.trim(),
      variety: document.getElementById('f-variety').value.trim(),
      location: document.getElementById('f-location').value.trim(),
      plannedDate: document.getElementById('f-planned').value || null,
      plantedDate: document.getElementById('f-planted').value || null,
      wateringFreq: selectedFreq,
      notes: document.getElementById('f-notes').value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    };

    if (id) plant.id = Number(id);
    const savedId = await dbPut('plants', plant);

    // Request notification permission when a planned date is set
    if (plant.plannedDate) await requestNotifPermission();

    toast(id ? 'Plant updated!' : 'Plant added!');
    const goId = id ? Number(id) : savedId;
    openPlantDetail(goId);
    renderPlantsList();
  });

  document.getElementById('cancel-form').addEventListener('click', () => {
    if (currentPlantId) {
      openPlantDetail(currentPlantId);
    } else {
      showView('home');
    }
  });
}

function openAddPlant() {
  document.getElementById('form-title').textContent = 'Add Plant';
  document.getElementById('plant-id').value = '';
  document.getElementById('plant-form').reset();
  selectedFreq = 3;
  document.querySelectorAll('.freq-btn').forEach(b => {
    b.classList.toggle('selected', Number(b.dataset.days) === 3);
  });
  currentPlantId = null;
  showView('add-plant');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
}

function openEditPlant(p) {
  document.getElementById('form-title').textContent = 'Edit Plant';
  document.getElementById('plant-id').value = p.id;
  document.getElementById('f-name').value = p.name || '';
  document.getElementById('f-variety').value = p.variety || '';
  document.getElementById('f-location').value = p.location || '';
  document.getElementById('f-planned').value = p.plannedDate || '';
  document.getElementById('f-planted').value = p.plantedDate || '';
  document.getElementById('f-notes').value = p.notes || '';
  selectedFreq = p.wateringFreq || 3;
  document.querySelectorAll('.freq-btn').forEach(b => {
    b.classList.toggle('selected', Number(b.dataset.days) === selectedFreq);
  });
  showView('add-plant');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
}

// ─── Photos ───────────────────────────────────────────────────────────────────
function setupPhotoInput() {
  const input = document.getElementById('photo-input');
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file || !pendingPhotoPlantId) return;
    const compressed = await compressImage(file, 1200);
    await dbPut('photos', {
      plantId: pendingPhotoPlantId,
      blob: compressed,
      takenAt: todayStr()
    });
    input.value = '';
    toast('Photo saved!');
    if (currentView === 'plant-detail') renderDetail(pendingPhotoPlantId);
  });
}

function compressImage(file, maxSize) {
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width: w, height: h } = img;
      if (w > maxSize || h > maxSize) {
        if (w > h) { h = Math.round(h * maxSize / w); w = maxSize; }
        else { w = Math.round(w * maxSize / h); h = maxSize; }
      }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => resolve(b), 'image/jpeg', 0.82);
    };
    img.src = url;
  });
}

// ─── Lightbox ─────────────────────────────────────────────────────────────────
function setupLightbox() {
  document.getElementById('lightbox-close').addEventListener('click', () => {
    document.getElementById('lightbox').classList.add('hidden');
  });
  document.getElementById('lightbox').addEventListener('click', e => {
    if (e.target === document.getElementById('lightbox')) {
      document.getElementById('lightbox').classList.add('hidden');
    }
  });
}

function openLightbox(url) {
  document.getElementById('lightbox-img').src = url;
  document.getElementById('lightbox').classList.remove('hidden');
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2200);
}

// ─── Date Utilities ───────────────────────────────────────────────────────────
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  const da = new Date(a + 'T12:00:00');
  const db = new Date(b + 'T12:00:00');
  return Math.round((db - da) / 86400000);
}

function fmt(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return new Date(Number(y), Number(m) - 1, Number(d))
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function relativeDay(dateStr) {
  const diff = daysBetween(dateStr, todayStr());
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return `${diff}d ago`;
}

function esc(str) {
  return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
