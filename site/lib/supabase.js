import { createClient } from '@supabase/supabase-js';

// Chave PUBLICÁVEL (somente leitura, protegida por RLS). Pode ficar no navegador.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabase = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
