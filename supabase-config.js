// Replace both placeholders with the URL and publishable key from the new Supabase project.
// The publishable key is intended for browser use; protect data with Row Level Security.
window.SUPABASE_URL = 'https://YOUR_PROJECT_REF.supabase.co';
window.SUPABASE_PUBLISHABLE_KEY = 'YOUR_SUPABASE_PUBLISHABLE_KEY';
const hasSupabaseConfig =
  window.SUPABASE_URL !== 'https://YOUR_PROJECT_REF.supabase.co' &&
  window.SUPABASE_PUBLISHABLE_KEY !== 'YOUR_SUPABASE_PUBLISHABLE_KEY';
window.supabaseClient = hasSupabaseConfig && window.supabase?.createClient
  ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_PUBLISHABLE_KEY)
  : null;
