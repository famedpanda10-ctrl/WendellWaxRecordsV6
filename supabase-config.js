// Supabase project connection. The publishable key is intended for browser use.
// Keep database access protected with the Row Level Security policies in SUPABASE-SETUP.md.
window.SUPABASE_URL = 'https://pofvhvdawtvewjrjsjhf.supabase.co';
window.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_fnw3sIiOrJndOSvimFdRLw_TOHFnmVl';
window.supabaseClient = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_PUBLISHABLE_KEY
);
