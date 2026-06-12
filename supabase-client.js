(function(){
  const cfg = window.SUPABASE_CONFIG || {};
  if (!cfg.url || !cfg.key || cfg.url.includes('your-project')) {
    console.warn('Supabase not configured. Falling back to localStorage persistence.');
    window.supabaseClient = null;
    return;
  }

  try {
    window.supabaseClient = supabase.createClient(cfg.url, cfg.key);
    console.info('Supabase client initialized');
  } catch (e) {
    console.warn('Could not initialize Supabase client:', e);
    window.supabaseClient = null;
  }
})();
