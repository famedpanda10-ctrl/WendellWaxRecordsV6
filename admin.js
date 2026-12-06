const db = window.supabaseClient;
const $ = id => document.getElementById(id);
const loginPanel = $('login-panel');
const managerPanel = $('manager-panel');
const status = $('admin-status');
let inventoryCache = [];
let musicCache = [];
let overviewRequest = 0;
let demandRequest = 0;
let demandRows = [];
let managerSessionRequest = 0;
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_AUDIO_SIZE = 50 * 1024 * 1024;
function message(text, target = status) { target.textContent = text; }
function safeText(value) { return String(value ?? ''); }
function cleanFileName(name) { return name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-'); }
async function uploadFile(bucket, file) {
  if (!file) return null;
  const isImage = bucket === 'product-images';
  const allowedTypes = isImage
    ? ['image/jpeg', 'image/png', 'image/webp', 'image/avif']
    : ['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/x-wav'];
  const maxSize = isImage ? MAX_IMAGE_SIZE : MAX_AUDIO_SIZE;
  if (!allowedTypes.includes(file.type) || file.size < 1 || file.size > maxSize) {
    throw new Error(isImage
      ? 'Choose a JPEG, PNG, WebP, or AVIF image up to 10 MB.'
      : 'Choose an MP3, M4A, OGG, or WAV audio file up to 50 MB.');
  }
  const path = `${crypto.randomUUID()}-${cleanFileName(file.name)}`;
  const { error } = await db.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  return path;
}
function publicUrl(bucket, path) { return path ? db.storage.from(bucket).getPublicUrl(path).data.publicUrl : null; }
async function refreshLists() {
  const [items, tracks] = await Promise.all([
    db.from('inventory_items').select('*').order('row_order', {ascending:true}).order('created_at', {ascending:false}),
    db.from('music_tracks').select('*').order('sort_order', {ascending:true}).order('created_at', {ascending:true})
  ]);
  if (items.error) throw items.error;
  if (tracks.error) throw tracks.error;
  inventoryCache = items.data || []; musicCache = tracks.data || [];
  renderInventoryList(); renderMusicList();
}
function makeRow(title, subtitle, editFn, deleteFn) {
  const row = document.createElement('div'); row.className = 'admin-row';
  const copy = document.createElement('div'); copy.textContent = title;
  const small = document.createElement('small'); small.textContent = subtitle; copy.append(small);
  const actions = document.createElement('div'); actions.className = 'admin-row-actions';
  const edit = document.createElement('button'); edit.textContent = 'EDIT'; edit.onclick = editFn;
  const del = document.createElement('button'); del.textContent = 'DELETE'; del.className = 'admin-button danger'; del.onclick = deleteFn;
  actions.append(edit, del); row.append(copy, actions); return row;
}
function renderInventoryList() {
  const list = $('inventory-list'); list.replaceChildren();
  const query = $('admin-inventory-search').value.trim().toLowerCase();
  const matches = inventoryCache.filter(item =>
    [item.title, item.artist, item.sku].some(value => String(value ?? '').toLowerCase().includes(query))
  );
  matches.forEach(item => {
    const availableQuantity = Math.max(0, Number(item.quantity || 0) - Number(item.reserved_quantity || 0));
    list.append(makeRow(item.title, `${item.artist || 'No artist'} · ${availableQuantity} available`, () => fillInventory(item), () => deleteInventory(item)));
  });
  if (!matches.length) list.textContent = query ? 'No listings match your search.' : 'No products added yet.';
}
function renderMusicList() {
  const list = $('music-list'); list.replaceChildren();
  musicCache.forEach(track => list.append(makeRow(track.title, `${track.artist} · ${track.is_active ? 'Active' : 'Hidden'}`, () => fillTrack(track), () => deleteTrack(track))));
  if (!musicCache.length) list.textContent = 'No music uploaded yet.';
}
function setSubmitState(form, busy, busyText) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return null;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = busyText;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalText || button.textContent;
    delete button.dataset.originalText;
  }
  return button;
}
function fillInventory(item) {
  $('inventory-id').value = item.id; $('item-title').value = item.title; $('item-artist').value = item.artist || '';
  $('item-price').value = item.price ?? ''; $('item-quantity').value = item.quantity ?? 0; $('item-format').value = item.format || '';
  $('item-genre').value = item.genre || ''; $('item-sku').value = item.sku || '';
  $('item-online').value = String(item.is_available_online !== false);
  $('item-condition').value = item.condition || ''; $('item-color').value = item.cover_color || '#c36c4c';
  $('item-image-urls').value = (item.additional_image_urls || []).join('\n');
  $('item-tracks').value = (item.track_listing || []).join('\n');
  $('item-description').value = item.description || ''; $('item-featured').value = String(!!item.featured);
  window.scrollTo({top: $('inventory-manager').offsetTop, behavior:'smooth'});
}
function fillTrack(track) {
  $('track-id').value = track.id; $('track-title').value = track.title; $('track-artist').value = track.artist;
  $('track-order').value = track.sort_order ?? 0; $('track-active').value = String(!!track.is_active);
  window.scrollTo({top: $('music-manager').offsetTop, behavior:'smooth'});
}
function clearInventory() { $('inventory-form').reset(); $('inventory-id').value = ''; $('item-quantity').value = 1; $('item-color').value = '#c36c4c'; }
function clearTrack() { $('music-form').reset(); $('track-id').value = ''; $('track-order').value = 0; }
async function deleteStorageFile(bucket, path) {
  if (!path) return;
  const references = bucket === 'product-images'
    ? await Promise.all([
      db.from('inventory_items').select('id', {count:'exact',head:true}).eq('image_path', path),
      db.from('music_tracks').select('id', {count:'exact',head:true}).eq('cover_image_path', path)
    ])
    : [await db.from('music_tracks').select('id', {count:'exact',head:true}).eq('audio_path', path)];
  const referenceError = references.find(result => result.error)?.error;
  if (referenceError) {
    console.warn('Could not verify storage-file references:', referenceError.message);
    return;
  }
  if (references.some(result => (result.count || 0) > 0)) return;
  const {error} = await db.storage.from(bucket).remove([path]);
  if (error) console.warn('Storage cleanup failed:', error.message);
}
async function deleteInventory(item) {
  if (!confirm(`Delete “${item.title}” from inventory?`)) return;
  const {error} = await db.from('inventory_items').delete().eq('id', item.id);
  if (error) return message(error.message);
  await deleteStorageFile('product-images', item.image_path); await refreshLists(); message('Inventory item deleted.');
}
async function deleteTrack(track) {
  if (!confirm(`Delete “${track.title}” from the playlist?`)) return;
  const {error} = await db.from('music_tracks').delete().eq('id', track.id);
  if (error) return message(error.message);
  await deleteStorageFile('music', track.audio_path); await refreshLists(); message('Track deleted.');
}
$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  setSubmitState(form, true, 'Signing in…');
  message('Signing in…', $('login-status'));
  try {
    const {error} = await db.auth.signInWithPassword({email:$('login-email').value.trim(), password:$('login-password').value});
    if (error) throw error;
    await checkSession();
  } catch (error) {
    message(error.message || 'Sign in failed. Please try again.', $('login-status'));
  } finally {
    setSubmitState(form, false);
  }
});
$('sign-out').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const {error} = await db.auth.signOut();
    if (error) throw error;
    await checkSession();
  } catch (error) {
    message(error.message || 'Sign out failed. Please try again.');
  } finally {
    button.disabled = false;
  }
});
async function checkSession() {
  const request = ++managerSessionRequest;
  const {data:{session}, error} = await db.auth.getSession();
  if (request !== managerSessionRequest) return;
  if (error) {
    message(error.message || 'Could not verify the administrator session.', $('login-status'));
    loginPanel.classList.remove('admin-hidden');
    managerPanel.classList.add('admin-hidden');
    managerPanel.dispatchEvent(new Event("manager-session-ended"));
    return;
  }
  const access = session ? await db.rpc('is_store_manager') : { data: false };
  if (request !== managerSessionRequest) return;
  const allowed = Boolean(session && access.data === true && !access.error);
  loginPanel.classList.toggle('admin-hidden', allowed);
  managerPanel.classList.toggle('admin-hidden', !allowed);
  if (session && !allowed) {
    message(access.error ? 'Owner access could not be verified. Confirm the Store Manager migration is installed.' : 'This account does not have Store Manager access.', $('login-status'));
  }
  if (!allowed) {
    managerPanel.dispatchEvent(new Event("manager-session-ended"));
    overviewRequest++;
    demandRequest++;
    demandRows = [];
    $('inventory-history-list').replaceChildren();
    $('demand-export').disabled = true;
    $('overview-results').hidden = true;
    for (const id of ['overview-inventory', 'overview-orders', 'overview-recent', 'overview-trend', 'overview-demand']) $(id).replaceChildren();
  }
  if (allowed && !$('overview-manager').classList.contains('admin-hidden')) loadOverview();
  if (allowed) { message(`Signed in as ${session.user.email}`); try { await refreshLists(); } catch (e) { message(e.message); } }
}
$('inventory-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  setSubmitState(form, true, 'Saving…');
  message('Saving inventory item…');
  let uploadedImagePath = null;
  try {
    const id = $('inventory-id').value; const existing = inventoryCache.find(item => item.id === id);
    const title = $('item-title').value.trim();
    const artist = $('item-artist').value.trim();
    const priceValue = $('item-price').value;
    const price = priceValue === '' ? null : Number(priceValue);
    const quantity = Number($('item-quantity').value);
    if (!title || title.length > 120 || artist.length > 120 ||
        (price !== null && (!Number.isFinite(price) || price < 0 || price > 999999.99)) ||
        !Number.isSafeInteger(quantity) || quantity < 0 || quantity > 2147483647) {
      throw new Error('Enter a valid title, price, and whole-number quantity.');
    }

    if (quantity < Number(existing?.reserved_quantity ?? 0)) {
      throw new Error('Quantity cannot be lower than the number of copies currently reserved.');
    }
    const photos = [...new Set($('item-image-urls').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
    if (photos.length > 6 || photos.some(value => {
      try {
        const url = new URL(value);
        return url.protocol !== 'https:' || Boolean(url.username || url.password) || value.length > 1800;
      } catch { return true; }
    })) throw new Error('Enter up to six valid HTTPS image URLs.');
    const tracks = $('item-tracks').value.split(/\r?\n/).map(track => track.trim()).filter(Boolean);
    if (tracks.length > 100 || tracks.some(track => track.length > 200)) {
      throw new Error('Enter no more than 100 tracks, each up to 200 characters.');
    }
    const imageFile = $('item-image').files[0];
    const imagePath = imageFile
      ? await uploadFile('product-images', imageFile)
      : existing?.image_path || null;
    if (imageFile) uploadedImagePath = imagePath;
    const payload = {
      title, artist, price, quantity, track_listing: tracks, additional_image_urls: photos,
      genre: $('item-genre').value.trim() || null,
      sku: $('item-sku').value.trim() || null,
      is_available_online: $('item-online').value === 'true',
      format:$('item-format').value.trim(),
      condition:$('item-condition').value.trim(),
      cover_color:$('item-color').value,
      description:$('item-description').value.trim(),
      featured:$('item-featured').value === 'true',
      image_path:imagePath,
      image_url:publicUrl('product-images', imagePath),
      date_added:existing?.date_added || new Date().toISOString(),
      row_order:existing?.row_order ?? inventoryCache.length
    };
    const result = id ? await db.from('inventory_items').update(payload).eq('id',id) : await db.from('inventory_items').insert(payload);
    if (result.error) throw result.error;
    uploadedImagePath = null;
    if (imageFile && existing?.image_path && existing.image_path !== imagePath) await deleteStorageFile('product-images', existing.image_path);
    clearInventory(); await refreshLists(); message('Inventory saved. The public page will show the update automatically.');
  } catch (error) {
    if (uploadedImagePath) await deleteStorageFile('product-images', uploadedImagePath);
    message(error.message || 'Inventory could not be saved.');
  } finally {
    setSubmitState(form, false);
  }
});
$('music-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  setSubmitState(form, true, 'Saving…');
  message('Saving track…');
  let uploadedAudioPath = null;
  let uploadedImagePath = null;
  try {
    const id = $('track-id').value; const existing = musicCache.find(track => track.id === id); const file = $('track-file').files[0];
    const imageFile = $('track-image').files[0];
    const title = $('track-title').value.trim();
    const artist = $('track-artist').value.trim();
    const sortOrder = Number($('track-order').value);
    if (!title || !artist || title.length > 120 || artist.length > 120 ||
        !Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 2147483647) {
      throw new Error('Enter a valid track title, artist, and whole-number order.');
    }
    if (!id && !file) throw new Error('Choose an audio file for the new track.');
    const audioPath = file ? await uploadFile('music', file) : existing?.audio_path;
    if (!audioPath) throw new Error('The audio file is missing.');
    if (file) uploadedAudioPath = audioPath;
    const coverImagePath = imageFile ? await uploadFile('product-images', imageFile) : (existing?.cover_image_path || null);
    if (imageFile) uploadedImagePath = coverImagePath;
    const coverImageUrl = coverImagePath ? publicUrl('product-images', coverImagePath) : (existing?.cover_image_url || null);
    const payload = {title, artist, audio_path:audioPath, cover_image_url:coverImageUrl, cover_image_path:coverImagePath, sort_order:sortOrder, is_active:$('track-active').value === 'true'};
    const result = id ? await db.from('music_tracks').update(payload).eq('id',id) : await db.from('music_tracks').insert(payload);
    if (result.error) throw result.error;
    uploadedAudioPath = null;
    uploadedImagePath = null;
    if (file && existing?.audio_path && existing.audio_path !== audioPath) await deleteStorageFile('music', existing.audio_path);
    if (imageFile && existing?.cover_image_path && existing.cover_image_path !== coverImagePath) await deleteStorageFile('product-images', existing.cover_image_path);
    clearTrack(); await refreshLists(); message('Track saved. The turntable playlist will update automatically.');
  } catch (error) {
    if (uploadedAudioPath) await deleteStorageFile('music', uploadedAudioPath);
    if (uploadedImagePath) await deleteStorageFile('product-images', uploadedImagePath);
    message(error.message || 'Track could not be saved.');
  } finally {
    setSubmitState(form, false);
  }
});
$('inventory-clear').addEventListener('click', clearInventory); $('track-clear').addEventListener('click', clearTrack);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function renderMetrics(target, metrics) {
  target.replaceChildren();
  for (const [label, value] of metrics) {
    const metric = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    metric.append(term, description);
    target.append(metric);
  }
}

function renderOverviewList(target, entries, emptyText) {
  target.replaceChildren();
  for (const text of entries.length ? entries : [emptyText]) {
    const item = document.createElement('li');
    item.textContent = text;
    target.append(item);
  }
}

async function loadOverview() {
  const request = ++overviewRequest;
  const output = $('overview-results');
  const status = $('overview-status');
  output.hidden = true;
  status.textContent = 'Loading overview…';
  try {
    const { data, error } = await db.rpc('store_manager_overview', { p_days: Number($('overview-days').value) });
    if (request !== overviewRequest) return;
    if (error) throw error;
    const { inventory, orders, recent, trend } = data;
    renderMetrics($('overview-inventory'), [
      ['Total units', inventory.units], ['Available units', inventory.available], ['Reserved units', inventory.reserved],
      ['Low-stock listings', inventory.low_stock], ['Out-of-stock listings', inventory.sold_out],
      ['Retail inventory value', usd.format(inventory.retail_value)]
    ]);
    renderMetrics($('overview-orders'), [
      ['Sales (USD)', usd.format(orders.sales_cents / 100)], ['Completed', orders.completed],
      ['Pending', orders.pending], ['Payment failed', orders.failed]
    ]);
    renderOverviewList($('overview-recent'), recent.map(order => {
      const total = new Intl.NumberFormat('en-US', { style: 'currency', currency: order.currency.toUpperCase() });
      return `${new Date(order.created_at).toLocaleDateString()} · ${order.id.slice(0, 8)} · ${order.status.replaceAll('_', ' ')} · ${total.format(order.total_cents / 100)}`;
    }), 'No orders in this period.');
    renderOverviewList($('overview-trend'), trend.map(day => `${day.day} · ${usd.format(day.cents / 100)}`), 'No paid orders in this period.');
    output.hidden = false;
    status.textContent = '';
    await loadWishlistDemand();
  } catch (error) {
    if (request !== overviewRequest) return;
    status.textContent = error.code === '42501' ? 'Store owner access is required.' : 'The overview could not be loaded. Try refreshing.';
  }
}

async function loadWishlistDemand() {
  const request = ++demandRequest;
  const list = $('overview-demand');
  demandRows = [];
  $('demand-export').disabled = true;
  renderOverviewList(list, [], 'Loading wishlist demand…');
  try {
    const { data, error } = await db.rpc('store_wishlist_demand_report', {
      p_search: $('demand-search').value.trim(), p_days: Number($('demand-days').value)
    });
    if (request !== demandRequest) return;
    if (error) throw error;
    demandRows = data || [];
    renderOverviewList(list, demandRows.map(item => [
      item.kind, item.label, `${item.customers} tracking`,
      item.last_seven_days == null ? null : `${item.last_seven_days} added in the past week`,
      item.waiting_customers == null ? null : `${item.waiting_customers} waiting`,
      item.minimum_budget == null ? null : `${usd.format(item.minimum_budget)}–${usd.format(item.maximum_budget)} budget`
    ].filter(Boolean).join(' · ')), 'No grouped tracking requests match this search.');
    $('demand-export').disabled = !demandRows.length;
  } catch {
    if (request === demandRequest) renderOverviewList(list, [], 'Wishlist demand is unavailable.');
  }
}

$('demand-form').addEventListener('submit', event => {
  event.preventDefault();
  loadWishlistDemand();
});

$('demand-export').addEventListener('click', () => {
  const fields = ['kind','label','customers','last_seven_days','waiting_customers','minimum_budget','maximum_budget'];
  const rows = [fields.join(','), ...demandRows.map(item => fields.map(key => csvCell(item[key])).join(','))];
  downloadCsv(rows, 'wendell-wishlist-demand.csv');
});

function downloadCsv(rows, filename) {
  const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const download = document.createElement('a');
  download.href = url;
  download.download = filename;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  const raw = String(value ?? '');
  const safe = typeof value !== 'number' && /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}

async function exportInventory() {
  const button = $('inventory-export');
  button.disabled = true;
  message('Preparing inventory export…');
  try {
    // Range requests keep exports complete even when PostgREST caps a response.
    const columns = ['id', 'title', 'artist', 'sku', 'genre', 'format', 'condition', 'price',
      'quantity', 'reserved_quantity', 'is_available_online', 'featured'];
    const rows = [columns.join(',')];
    const pageSize = 100;
    let offset = 0;
    while (true) {
      const { data, error } = await db.from('inventory_items').select(columns.join(','))
        .order('id').range(offset, offset + pageSize - 1);
      if (error) throw error;
      if (!data.length) break;
      for (const item of data) rows.push(columns.map(column => csvCell(item[column])).join(','));
      offset += data.length;
    }
    downloadCsv(rows, 'wendell-wax-inventory.csv');
    message(`Exported ${offset} inventory listings.`);
  } catch {
    message('The inventory export could not be prepared. Please try again.');
  } finally {
    button.disabled = false;
  }
}

$('inventory-export').addEventListener('click', exportInventory);
$('admin-inventory-search').addEventListener('input', renderInventoryList);
$('overview-days').addEventListener('change', loadOverview);
$('overview-refresh').addEventListener('click', loadOverview);
const managerSections = document.querySelectorAll('[data-section]');
managerSections.forEach(button => button.addEventListener('click', () => {
  managerSections.forEach(tab => {
    const selected = tab === button;
    $(`${tab.dataset.section}-manager`).classList.toggle('admin-hidden', !selected);
    tab.classList.toggle('active', selected);
    tab.classList.toggle('secondary', !selected);
    tab.setAttribute('aria-pressed', String(selected));
  });
  if (button.dataset.section === 'overview') loadOverview();
}));
if (db) {
  db.auth.onAuthStateChange(() => { setTimeout(checkSession, 0); });
  checkSession();
} else {
  $('login-form').querySelector('button[type="submit"]').disabled = true;
  message('Store Manager is unavailable until Supabase is connected.', $('login-status'));
}

let importRows = [];
let inventoryPreviewRequest = 0;
$('inventory-import-file').addEventListener('change', () => {
  inventoryPreviewRequest++;
  importRows = [];
  $('inventory-import-rows').replaceChildren();
  $('inventory-import-confirm').disabled = true;
});
$('inventory-import-preview').addEventListener('click', async () => {
  const request = ++inventoryPreviewRequest;
  importRows = [];
  $('inventory-import-confirm').disabled = true;
  const file = $('inventory-import-file').files[0];
  try {
    if (!file || file.size > 250000) throw new Error('Choose a CSV under 250 KB.');
    const { parseInventoryCsv } = await import('./inventory-import.mjs');
    const rows = parseInventoryCsv(await file.text());
    if (request !== inventoryPreviewRequest) return;
    importRows = rows;
    renderOverviewList($('inventory-import-rows'), rows.slice(0, 10).map(row =>
      `${row.title} · ${row.sku || 'No SKU'} · ${row.quantity} units`), '');
    message(`Validated ${rows.length} records. Showing the first ${Math.min(10, rows.length)}. Import creates new listings only.`);
    $('inventory-import-confirm').disabled = false;
  } catch (error) {
    if (request === inventoryPreviewRequest) message(error.message);
  }
});
$('inventory-import-confirm').addEventListener('click', async event => {
  if (!importRows.length) return;
  const control = event.currentTarget;
  control.disabled = true;
  try {
    const { error } = await db.from('inventory_items').insert(importRows);
    if (error) throw error;
    const count = importRows.length;
    importRows = [];
    $('inventory-import-file').value = '';
    $('inventory-import-rows').replaceChildren();
    message(`Imported ${count} records.`);
    await refreshLists();
  } catch (error) {
    message(importRows.length ? `Import failed: ${error.message}` : 'Records imported. The inventory list could not be refreshed.');
  } finally {
    control.disabled = !importRows.length;
  }
});
$('inventory-bulk-field').addEventListener('change', event => {
  const online = event.target.value === 'is_available_online';
  $('inventory-bulk-online-label').hidden = !online;
  $('inventory-bulk-value-label').hidden = online;
  $('inventory-bulk-value').value = '';
});
$('inventory-bulk-apply').addEventListener('click', async event => {
  const skus = [...new Set($('inventory-bulk-skus').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
  if (!skus.length || skus.length > 50 || skus.some(sku => sku.length > 80)) {
    message('Enter 1 to 50 exact SKUs, one per line.');
    return;
  }
  const fieldControl = $('inventory-bulk-field');
  const field = fieldControl.value;
  if (!['is_available_online', 'price', 'genre', 'format', 'condition'].includes(field)) return;
  const label = fieldControl.selectedOptions[0].text;
  let value = $('inventory-bulk-value').value.trim();
  let displayed = value;
  if (field === 'is_available_online') {
    value = $('inventory-bulk-online').value === 'true';
    displayed = value ? 'Available online' : 'In-store only';
  } else if (field === 'price') {
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) {
      message('Enter a price between $0 and $999,999.99, with up to two decimal places.');
      return;
    }
    value = Number(value);
    displayed = `$${value.toFixed(2)}`;
  } else if (!value || value.length > 80) {
    message('Enter a value up to 80 characters.');
    return;
  }
  if (!confirm(`Set ${label.toLowerCase()} to “${displayed}” for listings matching these ${skus.length} exact SKUs?`)) return;
  const control = event.currentTarget;
  control.disabled = true;
  try {
    const { data, error } = await db.from('inventory_items').update({ [field]: value }).in('sku', skus).select('sku');
    if (error) throw error;
    message(`Updated ${data.length} listings. ${skus.length - new Set(data.map(row => row.sku)).size} SKUs were not matched.`);
    await refreshLists();
  } catch (error) {
    message(error.message || 'Bulk inventory update failed.');
  } finally {
    control.disabled = false;
  }
});

$('inventory-history-refresh').addEventListener('click', async event => {
  const sessionRequest = managerSessionRequest;
  const control = event.currentTarget;
  const list = $('inventory-history-list');
  control.disabled = true;
  try {
    const { data, error } = await db.from('inventory_change_history')
      .select('id,listing_title,operation,before_stock,after_stock,created_at')
      .order('created_at', {ascending: false}).order('id',{ascending:false}).limit(30);
    if (sessionRequest !== managerSessionRequest) return;
    if (error) throw error;
    const summarize = stock => stock
      ? `${stock.quantity} units (${stock.reserved} reserved), ${stock.price == null ? 'unpriced' : usd.format(stock.price)}, ${stock.online ? 'online' : 'in-store only'}`
      : '—';
    renderOverviewList(list, data.map(row => `${new Date(row.created_at).toLocaleString()} · ${row.listing_title} · ${row.operation.toLowerCase()} · ${summarize(row.before_stock)} → ${summarize(row.after_stock)}`), 'No changes recorded yet.');
  } catch {
    if (sessionRequest === managerSessionRequest) renderOverviewList(list, [], 'Inventory history is unavailable.');
  } finally {
    control.disabled = false;
  }
});
