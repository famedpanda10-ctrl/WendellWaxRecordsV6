// Enter the verified project's URL and browser publishable key when Supabase is ready.
window.SUPABASE_URL = 'https://YOUR_PROJECT_REF.supabase.co';
window.SUPABASE_PUBLISHABLE_KEY = 'YOUR_SUPABASE_PUBLISHABLE_KEY';
window.supabaseClient = null;

(() => {
  try {
    const url = new URL(window.SUPABASE_URL.trim());
    const key = window.SUPABASE_PUBLISHABLE_KEY.trim();
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const validUrl = (url.protocol === 'https:' || (local && url.protocol === 'http:')) &&
      !url.username && !url.password && !url.search && !url.hash;
    if (!validUrl || url.hostname.toLowerCase() === 'your_project_ref.supabase.co' ||
        !key || key === 'YOUR_SUPABASE_PUBLISHABLE_KEY') return;

    window.initializeSupabaseClient = () => {
      if (!window.supabaseClient && window.supabase?.createClient) {
        window.supabaseClient = window.supabase.createClient(url.href, key, { auth: { storage: window.sessionStorage } });
      }
      return window.supabaseClient;
    };
    window.initializeSupabaseClient();
  } catch {
    // The storefront remains usable while the browser configuration is being set up.
  }
})();
