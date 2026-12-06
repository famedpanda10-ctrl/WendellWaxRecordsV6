const db = window.supabaseClient;
const $ = id => document.getElementById(id);
const loginPanel = $('login-panel');
const managerPanel = $('manager-panel');
const status = $('admin-status');
let inventoryCache = [];
let musicCache = [];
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
  inventoryCache.forEach(item => {
    const availableQuantity = Math.max(0, Number(item.quantity || 0) - Number(item.reserved_quantity || 0));
    list.append(makeRow(item.title, `${item.artist || 'No artist'} · ${availableQuantity} available`, () => fillInventory(item), () => deleteInventory(item)));
  });
  if (!inventoryCache.length) list.textContent = 'No products added yet.';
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
  $('item-condition').value = item.condition || ''; $('item-color').value = item.cover_color || '#c36c4c';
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
  const {data:{session}, error} = await db.auth.getSession();
  if (error) {
    message(error.message || 'Could not verify the administrator session.', $('login-status'));
    loginPanel.classList.remove('admin-hidden');
    managerPanel.classList.add('admin-hidden');
    return;
  }
  loginPanel.classList.toggle('admin-hidden', !!session); managerPanel.classList.toggle('admin-hidden', !session);
  if (session) { message(`Signed in as ${session.user.email}`); try { await refreshLists(); } catch (e) { message(e.message); } }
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

    const imageFile = $('item-image').files[0];
    const imagePath = imageFile
      ? await uploadFile('product-images', imageFile)
      : existing?.image_path || null;
    if (imageFile) uploadedImagePath = imagePath;
    const payload = {
      title, artist, price, quantity,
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
document.querySelectorAll('[data-section]').forEach(button => button.addEventListener('click', () => {
  const music = button.dataset.section === 'music'; $('inventory-manager').classList.toggle('admin-hidden', music); $('music-manager').classList.toggle('admin-hidden', !music);
  document.querySelectorAll('[data-section]').forEach(b => { b.classList.toggle('active', b === button); b.classList.toggle('secondary', b !== button); });
}));
if (db) {
  db.auth.onAuthStateChange(() => { setTimeout(checkSession, 0); });
  checkSession();
} else {
  $('login-form').querySelector('button[type="submit"]').disabled = true;
  message('Store Manager is unavailable. Check the Supabase connection before signing in.');
}
