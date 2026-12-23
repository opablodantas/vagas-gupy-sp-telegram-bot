import { supabase } from './supabase';

// Registro ANÔNIMO de uso para análise do produto: sem IP, sem nome, sem e-mail.
// A "sessão" é um código aleatório guardado só no navegador do usuário.
const SESSAO_KEY = 'vagas_gupy_sessao';
let sessaoMemoria = null;

function sessao() {
  try {
    let s = window.localStorage.getItem(SESSAO_KEY);
    if (!s) { s = novoId(); window.localStorage.setItem(SESSAO_KEY, s); }
    return s;
  } catch {
    if (!sessaoMemoria) sessaoMemoria = novoId();
    return sessaoMemoria;
  }
}

function novoId() {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; }
}

function dispositivo() {
  try { return window.matchMedia('(max-width: 760px)').matches ? 'mobile' : 'desktop'; } catch { return null; }
}

/** Envia um evento sem travar a tela; falhas são ignoradas. */
export function registrar(tipo, dados = {}) {
  if (!supabase || typeof window === 'undefined') return;
  // Navegadores controlados por automação (robôs, testes) se identificam: marcamos para o painel poder excluir.
  let auto = false;
  try { auto = navigator.webdriver === true; } catch { /* ignora */ }
  const extra = auto ? { ...dados, auto: true } : dados;
  supabase.from('eventos').insert({ sessao: sessao(), tipo, dispositivo: dispositivo(), dados: extra }).then(() => {}, () => {});
}
