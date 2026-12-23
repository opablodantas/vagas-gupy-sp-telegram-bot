import { createClient } from '@supabase/supabase-js';

// Cliente só do painel admin: guarda a sessão do login (link mágico) neste navegador.
// Usa a mesma chave PUBLICÁVEL do site; quem decide o acesso é o banco (função is_admin).
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let cliente = null;

export function supabaseAdmin() {
  if (!url || !key || typeof window === 'undefined') return null;
  if (!cliente) {
    cliente = createClient(url, key, {
      auth: { persistSession: true, detectSessionInUrl: true, flowType: 'implicit', storageKey: 'vagas-gupy-admin' },
    });
  }
  return cliente;
}
