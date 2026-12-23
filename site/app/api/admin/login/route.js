import { createClient } from '@supabase/supabase-js';

// Envia o link de acesso ao painel SÓ para e-mails da lista ADMIN_EMAILS (variável da Vercel).
// A resposta é sempre a mesma, para não revelar quais e-mails são administradores.
export async function POST(req) {
  let email = '';
  try { email = String((await req.json()).email || '').trim().toLowerCase(); } catch { /* corpo inválido */ }

  const permitidos = (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (email && permitidos.includes(email) && url && key) {
    const supabase = createClient(url, key, { auth: { persistSession: false, flowType: 'implicit' } });
    const origem = new URL(req.url).origin;
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${origem}/admin`, shouldCreateUser: true },
    });
    if (error) console.error('admin login:', error.message);
  }

  return Response.json({ ok: true });
}
