const db = window.supabaseClient;
const $ = id => document.getElementById(id);
const loginPanel = $('login-panel');
const managerPanel = $('manager-panel');
const status = $('admin-status');
let inventoryCache = [];
let musicCache = [];
function message(text, target = status) { target.textContent = text; }
function safeText(value) { return String(value ?? ''); }
function cleanFileName(name) { return name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-'); }
async function uploadFile(bucket, file) {
  if (!file) return null;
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
  inventoryCache.forEach(item => list.append(makeRow(item.title, `${item.artist || 'No artist'} · ${item.quantity} in stock`, () => fillInventory(item), () => deleteInventory(item))));
  if (!inventoryCache.length) list.textContent = 'No products added yet.';
}
function renderMusicList() {
  const list = $('music-list'); list.replaceChildren();
  musicCache.forEach(track => list.append(makeRow(track.title, `${track.artist} · ${track.is_active ? 'Active' : 'Hidden'}`, () => fillTrack(track), () => deleteTrack(track))));
  if (!musicCache.length) list.textContent = 'No music uploaded yet.';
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
async function deleteStorageFile(bucket, path) { if (!path) return; const {error} = await db.storage.from(bucket).remove([path]); if (error) console.warn('Storage cleanup failed:', error.message); }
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
  event.preventDefault(); message('Signing in…', $('login-status'));
  const {error} = await db.auth.signInWithPassword({email:$('login-email').value.trim(), password:$('login-password').value});
  if (error) return message(error.message, $('login-status'));
  await checkSession();
});
$('sign-out').addEventListener('click', async () => { await db.auth.signOut(); await checkSession(); });
async function checkSession() {
  const {data:{session}} = await db.auth.getSession();
  loginPanel.classList.toggle('admin-hidden', !!session); managerPanel.classList.toggle('admin-hidden', !session);
  if (session) { message(`Signed in as ${session.user.email}`); try { await refreshLists(); } catch (e) { message(e.message); } }
}
$('inventory-form').addEventListener('submit', async event => {
  event.preventDefault(); message('Saving inventory item…');
  try {
    const id = $('inventory-id').value; const existing = inventoryCache.find(item => item.id === id);
    const imageFile = $('item-image').files[0]; const imagePath = imageFile ? await uploadFile('product-images', imageFile) : existing?.image_path || null;
    const payload = {title:$('item-title').value.trim(), artist:$('item-artist').value.trim(), price:$('item-price').value === '' ? null : Number($('item-price').value), quantity:Number($('item-quantity').value), format:$('item-format').value.trim(), condition:$('item-condition').value.trim(), cover_color:$('item-color').value, description:$('item-description').value.trim(), featured:$('item-featured').value === 'true', image_path:imagePath, image_url:publicUrl('product-images', imagePath), date_added:existing?.date_added || new Date().toISOString(), row_order:existing?.row_order ?? inventoryCache.length};
    const result = id ? await db.from('inventory_items').update(payload).eq('id',id) : await db.from('inventory_items').insert(payload);
    if (result.error) throw result.error;
    if (imageFile && existing?.image_path && existing.image_path !== imagePath) await deleteStorageFile('product-images', existing.image_path);
    clearInventory(); await refreshLists(); message('Inventory saved. The public page will show the update automatically.');
  } catch (error) { message(error.message); }
});
$('music-form').addEventListener('submit', async event => {
  event.preventDefault(); message('Saving track…');
  try {
    const id = $('track-id').value; const existing = musicCache.find(track => track.id === id); const file = $('track-file').files[0];
    const imageFile = $('track-image').files[0];
    if (!id && !file) throw new Error('Choose an audio file for the new track.');
    const audioPath = file ? await uploadFile('music', file) : existing.audio_path;
    const coverImagePath = imageFile ? await uploadFile('product-images', imageFile) : (existing?.cover_image_path || null);
    const coverImageUrl = coverImagePath ? publicUrl('product-images', coverImagePath) : (existing?.cover_image_url || null);
    const payload = {title:$('track-title').value.trim(), artist:$('track-artist').value.trim(), audio_path:audioPath, cover_image_url:coverImageUrl, cover_image_path:coverImagePath, sort_order:Number($('track-order').value), is_active:$('track-active').value === 'true'};
    const result = id ? await db.from('music_tracks').update(payload).eq('id',id) : await db.from('music_tracks').insert(payload);
    if (result.error) throw result.error;
    if (file && existing?.audio_path && existing.audio_path !== audioPath) await deleteStorageFile('music', existing.audio_path);
    if (imageFile && existing?.cover_image_path && existing.cover_image_path !== coverImagePath) await deleteStorageFile('product-images', existing.cover_image_path);
    clearTrack(); await refreshLists(); message('Track saved. The turntable playlist will update automatically.');
  } catch (error) { message(error.message); }
});
$('inventory-clear').addEventListener('click', clearInventory); $('track-clear').addEventListener('click', clearTrack);
document.querySelectorAll('[data-section]').forEach(button => button.addEventListener('click', () => {
  const music = button.dataset.section === 'music'; $('inventory-manager').classList.toggle('admin-hidden', music); $('music-manager').classList.toggle('admin-hidden', !music);
  document.querySelectorAll('[data-section]').forEach(b => { b.classList.toggle('active', b === button); b.classList.toggle('secondary', b !== button); });
}));
db.auth.onAuthStateChange(() => { setTimeout(checkSession, 0); });
checkSession();
