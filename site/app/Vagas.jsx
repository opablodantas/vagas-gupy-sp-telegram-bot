'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../lib/supabase';
import { registrar } from '../lib/eventos';

const UF = {
  'Acre': 'AC', 'Alagoas': 'AL', 'Amapá': 'AP', 'Amazonas': 'AM', 'Bahia': 'BA', 'Ceará': 'CE', 'Distrito Federal': 'DF',
  'Espírito Santo': 'ES', 'Goiás': 'GO', 'Maranhão': 'MA', 'Mato Grosso': 'MT', 'Mato Grosso do Sul': 'MS', 'Minas Gerais': 'MG',
  'Pará': 'PA', 'Paraíba': 'PB', 'Paraná': 'PR', 'Pernambuco': 'PE', 'Piauí': 'PI', 'Rio de Janeiro': 'RJ', 'Rio Grande do Norte': 'RN',
  'Rio Grande do Sul': 'RS', 'Rondônia': 'RO', 'Roraima': 'RR', 'Santa Catarina': 'SC', 'São Paulo': 'SP', 'Sergipe': 'SE', 'Tocantins': 'TO',
};
const WP = { 'on-site': 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' };
const WP_KEYS = ['on-site', 'hybrid', 'remote'];
// Ícone de cada modelo de trabalho no card (prédio, prédio + casa, casa)
const WP_ICON = {
  'on-site': <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="1" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M10 21v-4h4v4" /></svg>,
  hybrid: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 16l-4-4 4-4M17 8l4 4-4 4M3 12h18" /></svg>,
  remote: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5" /></svg>,
};
const TIMES = [['all', 'Qualquer data'], ['1h', 'Última hora'], ['12h', 'Últimas 12h'], ['24h', 'Últimas 24h']];
const HOURS = { '1h': 1, '12h': 12, '24h': 24 };
const PER = [60, 120, 180, 240, 300, 600]; // múltiplos de 6 (cards por linha)
const DEFAULT_UF = ''; // padrão: todos os estados
const POLL_MS = 60_000;
const LAST_VISIT_KEY = 'vagas_gupy_ultima_visita';
const TZ = 'America/Sao_Paulo';

const uf = (estado) => UF[estado] || estado || '';
const pad = (n) => String(n).padStart(2, '0');
function toLocalInput(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function fmtDate(iso) {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');
}
function fmtShort(v) {
  const d = new Date(v);
  return isNaN(d) ? '…' : d.toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
}
function ago(iso, now) {
  const m = (now - new Date(iso).getTime()) / 60000;
  if (m < 1) return 'agora';
  if (m < 60) return `há ${Math.round(m)} min`;
  if (m < 1440) return `há ${Math.floor(m / 60)} h`;
  return `há ${Math.floor(m / 1440)} d`;
}
function readLS(k) { try { return window.localStorage.getItem(k); } catch { return null; } }
function writeLS(k, v) { try { window.localStorage.setItem(k, v); } catch { /* armazenamento indisponível */ } }

/** Lê os filtros da URL (assim o usuário pode favoritar a busca e o F5 mantém tudo). */
function useFilters() {
  const sp = useSearchParams();
  return useMemo(() => {
    const modelo = sp.get('modelo');
    const wp = modelo === null ? [...WP_KEYS] : modelo.split(',').filter((k) => WP_KEYS.includes(k));
    const por = Number(sp.get('por'));
    return {
      q: sp.get('q') || '',
      estado: sp.has('estado') ? sp.get('estado') : DEFAULT_UF,
      cidade: sp.get('cidade') || '',
      data: ['1h', '12h', '24h', 'custom'].includes(sp.get('data')) ? sp.get('data') : 'all',
      de: sp.get('de') || '',
      ate: sp.get('ate') || '',
      wp,
      por: PER.includes(por) ? por : 60,
      pag: Math.max(1, Number(sp.get('pag')) || 1),
    };
  }, [sp]);
}

/** Aplica os filtros comuns (sem paginação) a uma consulta do Supabase. */
function applyFilters(query, f, { withTime = true } = {}) {
  if (f.estado) query = query.eq('estado', f.estado);
  if (f.cidade) query = query.eq('cidade', f.cidade);
  if (f.wp.length < 3) query = query.in('modelo', f.wp);
  const q = f.q.replace(/[%*,()"\\.:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (q) query = query.or(`titulo.ilike."%${q}%",empresa.ilike."%${q}%"`);
  if (withTime) {
    if (HOURS[f.data]) query = query.gte('publicada_em', new Date(Date.now() - HOURS[f.data] * 3600_000).toISOString());
    if (f.data === 'custom') {
      const de = new Date(f.de), ate = new Date(f.ate);
      if (!isNaN(de)) query = query.gte('publicada_em', de.toISOString());
      if (!isNaN(ate)) query = query.lte('publicada_em', ate.toISOString());
    }
  }
  return query;
}

const Icon = {
  search: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B7489" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>,
  cal: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  caret: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>,
  pin: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6B7489" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>,
  up: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7CE3A0" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12l7-7 7 7" /></svg>,
  left: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>,
  right: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>,
  logo: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 12l6-6" /></svg>,
};

export default function Vagas() {
  const f = useFilters();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const [jobs, setJobs] = useState([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [estados, setEstados] = useState([]);
  const [cidades, setCidades] = useState([]);
  const [coletor, setColetor] = useState(null);
  const [lastHour, setLastHour] = useState(null);
  const [pending, setPending] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [qInput, setQInput] = useState(f.q);
  const [dateOpen, setDateOpen] = useState(false);
  const [wpOpen, setWpOpen] = useState(false);
  const [draft, setDraft] = useState({ de: '', ate: '' });
  const [reloadKey, setReloadKey] = useState(0);

  // "loadedAt": quando a lista foi carregada; "newSince": vagas coletadas depois disso ganham o selo NOVA.
  const loadedAt = useRef(null);
  const [newSince, setNewSince] = useState(null);
  const dateRef = useRef(null);
  const wpRef = useRef(null);

  // Vagas que chegaram desde a última visita aparecem como NOVA (horário do banco, não do aparelho).
  const visitSaved = useRef(false);
  useEffect(() => {
    const prev = readLS(LAST_VISIT_KEY);
    if (prev) setNewSince(prev);
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* sem referência */ }
    registrar('visita', {
      ref, retorno: Boolean(prev),
      utm_source: sp.get('utm_source') || undefined, utm_medium: sp.get('utm_medium') || undefined, utm_campaign: sp.get('utm_campaign') || undefined,
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Atualiza a URL (mantém a sessão do usuário e permite favoritar a busca). */
  const update = useCallback((patch, { keepPage = false } = {}) => {
    const p = new URLSearchParams(sp.toString());
    const next = { ...patch };
    if (!keepPage) next.pag = 1;
    for (const [k, v] of Object.entries(next)) {
      if (k === 'wp') { if (v.length === 3) p.delete('modelo'); else p.set('modelo', v.join(',')); continue; }
      if (k === 'estado') { if (v === DEFAULT_UF) p.delete('estado'); else p.set('estado', v); continue; }
      const def = { data: 'all', por: 60, pag: 1 }[k];
      if (v === '' || v === null || v === undefined || v === def) p.delete(k); else p.set(k, String(v));
    }
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [sp, router, pathname]);

  // Busca com pequeno atraso enquanto digita
  useEffect(() => { setQInput(f.q); }, [f.q]);
  useEffect(() => {
    if (qInput === f.q) return;
    const t = setTimeout(() => update({ q: qInput }), 350);
    return () => clearTimeout(t);
  }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  // Estados e status do coletor
  useEffect(() => {
    if (!supabase) return;
    supabase.rpc('estados_com_vagas').then(({ data }) => {
      if (data?.length) setEstados(data.map((r) => r.estado));
    });
  }, []);
  useEffect(() => {
    if (!supabase || !f.estado) { setCidades([]); return; }
    supabase.rpc('cidades_por_estado', { uf: f.estado }).then(({ data }) => setCidades((data || []).map((r) => r.cidade)));
  }, [f.estado]);

  const loadMeta = useCallback(async () => {
    if (!supabase) return;
    const [st, lh] = await Promise.all([
      supabase.from('coletor_status').select('ultima_execucao').eq('id', 1).maybeSingle(),
      supabase.from('vagas').select('id', { count: 'exact', head: true }).gte('publicada_em', new Date(Date.now() - 3600_000).toISOString()),
    ]);
    if (st.data) setColetor(st.data.ultima_execucao);
    if (typeof lh.count === 'number') setLastHour(lh.count);
    setNow(Date.now());
  }, []);

  // Lista principal: paginação feita no banco (só a página pedida é baixada)
  useEffect(() => {
    if (!supabase) { setStatus('error'); return; }
    let cancel = false;
    async function run() {
      setStatus('loading');
      if (f.wp.length === 0) { setJobs([]); setTotal(0); setStatus('ready'); return; }
      const start = (f.pag - 1) * f.por;
      const query = applyFilters(
        supabase.from('vagas').select('id,link,titulo,empresa,cidade,estado,modelo,publicada_em,coletada_em', { count: 'exact' }),
        f,
      ).order('publicada_em', { ascending: false }).order('id', { ascending: false }).range(start, start + f.por - 1);
      // Referência de "novas vagas": a vaga mais recente já gravada no banco (imune a relógio errado no aparelho).
      const latestQ = supabase.from('vagas').select('coletada_em').order('coletada_em', { ascending: false }).limit(1);
      const [{ data, count, error }, latest] = await Promise.all([query, latestQ]);
      if (cancel) return;
      if (error) { setStatus('error'); registrar('erro', { etapa: 'lista', codigo: error.code || null }); return; }
      loadedAt.current = latest.data?.[0]?.coletada_em || '1970-01-01T00:00:00Z';
      if (!visitSaved.current) { visitSaved.current = true; writeLS(LAST_VISIT_KEY, loadedAt.current); }
      setJobs(data || []);
      setTotal(count || 0);
      registrar('consulta', {
        q: f.q || undefined, estado: f.estado || 'todos', cidade: f.cidade || undefined, data: f.data,
        modelo: f.wp.length === 3 ? 'todos' : f.wp.join(',') || 'nenhum', por: f.por, pag: f.pag, total: count || 0,
      });
      setPending(0);
      setStatus('ready');
    }
    run();
    loadMeta();
    return () => { cancel = true; };
  }, [f, reloadKey, loadMeta]);

  // A cada minuto: conta vagas novas que chegaram desde o carregamento (sem mexer na lista)
  useEffect(() => {
    if (!supabase) return;
    const id = setInterval(async () => {
      if (document.hidden || !loadedAt.current || f.wp.length === 0) return;
      const { count } = await applyFilters(
        supabase.from('vagas').select('id', { count: 'exact', head: true }), f, { withTime: false },
      ).gt('coletada_em', loadedAt.current);
      setPending(count || 0);
      loadMeta();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [f, loadMeta]);

  // Título da aba mostra quantas vagas novas chegaram
  useEffect(() => {
    document.title = pending > 0 ? `(${pending}) Vagas Gupy` : 'Vagas Gupy — vagas novas em tempo real';
  }, [pending]);

  // Fecha janelas suspensas ao clicar fora ou apertar Esc
  useEffect(() => {
    function onDown(e) {
      if (dateRef.current && !dateRef.current.contains(e.target)) setDateOpen(false);
      if (wpRef.current && !wpRef.current.contains(e.target)) setWpOpen(false);
    }
    function onKey(e) { if (e.key === 'Escape') { setDateOpen(false); setWpOpen(false); } }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, []);

  function showPending() {
    registrar('mostrar_novas', { quantidade: pending });
    setNewSince(loadedAt.current);
    if (f.pag !== 1) update({}, { keepPage: false }); else setReloadKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function goPage(n) { update({ pag: n }, { keepPage: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function openDate() {
    const n = new Date();
    setDraft({ de: f.de || toLocalInput(new Date(n.getTime() - 6 * 3600_000)), ate: f.ate || toLocalInput(n) });
    setDateOpen((o) => !o); setWpOpen(false);
  }
  function applyDate() { update({ data: 'custom', de: draft.de, ate: draft.ate }); setDateOpen(false); }
  function toggleWp(k) { const s = new Set(f.wp); s.has(k) ? s.delete(k) : s.add(k); update({ wp: WP_KEYS.filter((x) => s.has(x)) }); }
  function clearAll() { setQInput(''); update({ q: '', estado: DEFAULT_UF, cidade: '', data: 'all', de: '', ate: '', wp: [...WP_KEYS] }); }

  const pages = Math.max(1, Math.ceil(total / f.por));
  const page = Math.min(f.pag, pages);
  const start = total ? (page - 1) * f.por + 1 : 0;
  const lo = Math.max(1, Math.min(page - 2, pages - 4));
  const pageNums = Array.from({ length: Math.min(5, pages) }, (_, i) => lo + i).filter((n) => n <= pages);
  const wpSummary = f.wp.length === 3 ? 'Todos os modelos' : f.wp.length === 0 ? 'Nenhum selecionado' : f.wp.map((k) => WP[k]).join(', ');
  const coletorMin = coletor ? Math.round((now - new Date(coletor).getTime()) / 60000) : null;
  const coletorOk = coletorMin !== null && coletorMin <= 30; // o agendamento do GitHub pode atrasar alguns minutos
  const scope = f.cidade ? `${f.cidade} – ${uf(f.estado)}` : f.estado ? `Estado de ${uf(f.estado)}` : 'Todos os estados';
  const estadoOpts = Array.from(new Set([...estados, ...(f.estado ? [f.estado] : [])])).filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'));

  return (
    <div>
      <header className="top">
        <div className="brand grotesk"><span className="logo">{Icon.logo}</span>Vagas Gupy</div>
        <div className="live" aria-live="polite">
          <span className={`dot ${coletor && !coletorOk ? 'off' : ''}`} />
          {coletor && !coletorOk ? (
            <span>Coleta pausada · última há {coletorMin >= 60 ? `${Math.floor(coletorMin / 60)} h` : `${coletorMin} min`}</span>
          ) : (
            <span><b style={{ color: 'var(--ink)' }}>Ao vivo</b>{lastHour !== null && <> · {lastHour}<span className="long"> {lastHour === 1 ? 'vaga' : 'vagas'} na última hora</span></>}{coletorMin !== null && <span className="long"> · atualizado há {coletorMin < 1 ? 'menos de 1' : coletorMin} min</span>}</span>
          )}
        </div>
      </header>

      <div className="wrap">
        <section className="filters" aria-label="Filtros">
          <div className="row1">
            <label className="search">
              <span className="sr">Buscar vaga</span>
              {Icon.search}
              <input type="search" placeholder="Digite o cargo: analista de dados, vendedor, estágio…" value={qInput} onChange={(e) => setQInput(e.target.value)} />
            </label>
            <label className="uf">
              <span className="sr">Estado</span>
              <select className="sel" value={f.estado} onChange={(e) => update({ estado: e.target.value, cidade: '' })}>
                <option value="">Todos os estados</option>
                {estadoOpts.map((e) => <option key={e} value={e}>{e}</option>)}
              </select>
            </label>
            <label className="city">
              <span className="sr">Cidade</span>
              <select className="sel" value={f.cidade} disabled={!f.estado} onChange={(e) => update({ cidade: e.target.value })}>
                <option value="">{f.estado ? `Todas as cidades de ${uf(f.estado)}` : 'Escolha um estado'}</option>
                {f.cidade && !cidades.includes(f.cidade) && <option value={f.cidade}>{f.cidade}</option>}
                {cidades.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>

          <div className="row2">
            <div className="group">
              <span className="label">Data de criação</span>
              <div className="dates group" style={{ flexDirection: 'row' }}>
                {TIMES.map(([k, l]) => (
                  <button key={k} type="button" className={`pill ${f.data === k ? 'on' : ''}`} aria-pressed={f.data === k} onClick={() => { update({ data: k, de: '', ate: '' }); setDateOpen(false); }}>{l}</button>
                ))}
                <span className="anchor anchor-date" ref={dateRef}>
                  <button type="button" className={`pill ${f.data === 'custom' ? 'on' : ''}`} aria-haspopup="dialog" aria-expanded={dateOpen} onClick={openDate}>
                    {Icon.cal}{f.data === 'custom' ? `${fmtShort(f.de)} → ${fmtShort(f.ate)}` : 'Personalizado'}{Icon.caret}
                  </button>
                  {dateOpen && (
                    <div className="pop left pop-date" role="dialog" aria-label="Período personalizado">
                      <b style={{ fontSize: 14 }}>Período personalizado</b>
                      <label>De<input type="datetime-local" value={draft.de} onChange={(e) => setDraft((d) => ({ ...d, de: e.target.value }))} /></label>
                      <label>Até<input type="datetime-local" value={draft.ate} onChange={(e) => setDraft((d) => ({ ...d, ate: e.target.value }))} /></label>
                      <div className="pop-actions">
                        <button type="button" className="btn ghost" onClick={() => setDateOpen(false)}>Cancelar</button>
                        <button type="button" className="btn" onClick={applyDate}>Aplicar</button>
                      </div>
                    </div>
                  )}
                </span>
              </div>
            </div>

            <div className="group">
              <span className="label">Modelo de trabalho</span>
              <span className="anchor wp-drop" ref={wpRef}>
                <button type="button" className="drop" aria-haspopup="listbox" aria-expanded={wpOpen} onClick={() => { setWpOpen((o) => !o); setDateOpen(false); }}>
                  <span>{wpSummary}</span>{Icon.caret}
                </button>
                {wpOpen && (
                  <div className="pop right pop-wp">
                    {WP_KEYS.map((k) => (
                      <label key={k}><input type="checkbox" checked={f.wp.includes(k)} onChange={() => toggleWp(k)} />{WP[k]}</label>
                    ))}
                    <div style={{ borderTop: '1px solid var(--soft)', marginTop: 4, paddingTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <button type="button" className="btn link" style={{ fontSize: 13 }} onClick={() => update({ wp: [...WP_KEYS] })}>Selecionar todos</button>
                      <button type="button" className="btn" style={{ minHeight: 36 }} onClick={() => setWpOpen(false)}>Pronto</button>
                    </div>
                  </div>
                )}
              </span>
              <div className="chips-wp">
                {WP_KEYS.map((k) => (
                  <button key={k} type="button" className={`pill ${f.wp.includes(k) ? 'on' : ''}`} aria-pressed={f.wp.includes(k)} onClick={() => toggleWp(k)}>{WP[k]}</button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="list">
          {pending > 0 && (
            <button type="button" className="banner" onClick={showPending}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{Icon.up}<span><b>{pending} {pending === 1 ? 'nova vaga' : 'novas vagas'}</b> {pending === 1 ? 'chegou' : 'chegaram'} desde que você abriu a página</span></span>
              <span className="cta">Mostrar novas vagas</span>
            </button>
          )}

          <div className="res">
            <div>
              <h1 className="grotesk">{status === 'loading' ? 'Carregando vagas…' : `${total.toLocaleString('pt-BR')} ${total === 1 ? 'vaga encontrada' : 'vagas encontradas'}`}</h1>
              <p>{total ? `Mostrando ${start}–${Math.min(start + f.por - 1, total)}` : 'Mostrando 0'} · mais recentes primeiro · {scope}</p>
            </div>
            <div className="res-actions">
              <button type="button" className="btn link clear" onClick={clearAll}>Limpar filtros</button>
              <label className="per">Vagas por página
                <select value={f.por} onChange={(e) => update({ por: Number(e.target.value) })}>
                  {PER.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
          </div>

          {status === 'error' && (
            <div className="empty" role="alert">
              <h2 className="grotesk">Não foi possível carregar as vagas agora</h2>
              <p>Verifique sua conexão e tente de novo em instantes.</p>
              <div className="acts"><button type="button" className="btn" onClick={() => setReloadKey((k) => k + 1)}>Tentar novamente</button></div>
            </div>
          )}

          {status === 'ready' && total === 0 && (
            <div className="empty">
              <h2 className="grotesk">Nenhuma vaga com esses filtros</h2>
              <p>{f.wp.length === 0 ? 'Selecione pelo menos um modelo de trabalho.' : 'Tente ampliar o período, remover a cidade ou mudar a busca.'}</p>
              <div className="acts">
                {f.data !== 'all' && <button type="button" className="btn" onClick={() => update({ data: 'all', de: '', ate: '' })}>Ver qualquer data</button>}
                {f.cidade && <button type="button" className="btn ghost" onClick={() => update({ cidade: '' })}>Buscar em todo o estado</button>}
                {f.q && <button type="button" className="btn ghost" onClick={() => { setQInput(''); update({ q: '' }); }}>Limpar busca</button>}
                {f.wp.length < 3 && <button type="button" className="btn ghost" onClick={() => update({ wp: [...WP_KEYS] })}>Todos os modelos</button>}
              </div>
            </div>
          )}

          {status === 'loading' && (
            <div className="grid" aria-hidden="true">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="card">
                  <div className="sk" style={{ width: 80, height: 22, borderRadius: 999 }} />
                  <div className="sk" style={{ width: '92%', height: 18, marginTop: 6 }} />
                  <div className="sk" style={{ width: '70%', height: 18 }} />
                  <div className="sk" style={{ width: '50%', height: 13 }} />
                  <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="sk" style={{ width: '75%', height: 12 }} />
                    <div className="sk" style={{ width: '60%', height: 12 }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {status === 'ready' && total > 0 && (
            <div className="grid">
              {jobs.map((j, i) => (
                <a key={j.id} className="card" href={j.link} target="_blank" rel="noopener noreferrer"
                  onClick={() => registrar('clique_vaga', {
                    vaga_id: j.id, posicao: start + i, pag: page, modelo: j.modelo, cidade: j.cidade,
                    nova: Boolean(newSince && new Date(j.coletada_em) > new Date(newSince)),
                    idade_min: Math.round((Date.now() - new Date(j.publicada_em).getTime()) / 60000), q: f.q || undefined,
                  })}>
                  <div className="card-top">
                    <span className={`tag tag-${j.modelo || 'na'}`} title="Modelo de trabalho">{WP_ICON[j.modelo]}{WP[j.modelo] || 'Não informado'}</span>
                    {newSince && new Date(j.coletada_em) > new Date(newSince) && <span className="new">NOVA</span>}
                    <span className="ago">{ago(j.publicada_em, now)}</span>
                  </div>
                  <h3 className="grotesk">{j.titulo}</h3>
                  <p className="company">{j.empresa || 'Empresa não informada'}</p>
                  <div className="meta">
                    <span>{Icon.pin}{[j.cidade, uf(j.estado)].filter(Boolean).join(' – ') || 'Local não informado'}</span>
                    <span>{Icon.cal}{fmtDate(j.publicada_em)}</span>
                  </div>
                </a>
              ))}
            </div>
          )}

          {status === 'ready' && pages > 1 && (
            <>
              <nav className="pager" aria-label="Paginação">
                <button type="button" className="pg" aria-label="Página anterior" disabled={page === 1} onClick={() => goPage(page - 1)}>{Icon.left}</button>
                {pageNums.map((n) => (
                  <button key={n} type="button" className={`pg ${n === page ? 'on' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => goPage(n)}>{n}</button>
                ))}
                <button type="button" className="pg" aria-label="Próxima página" disabled={page === pages} onClick={() => goPage(page + 1)}>{Icon.right}</button>
                <span className="info">Página {page} de {pages}</span>
              </nav>
              <nav className="pager-m" aria-label="Paginação">
                <button type="button" className="btn ghost" disabled={page === 1} onClick={() => goPage(page - 1)}>Anterior</button>
                <span style={{ fontSize: 13, color: 'var(--muted)' }}>Página <b style={{ color: 'var(--ink)' }}>{page}</b> de {pages}</span>
                <button type="button" className="btn" disabled={page === pages} onClick={() => goPage(page + 1)}>Próxima</button>
              </nav>
            </>
          )}

          <p className="foot">Vagas públicas publicadas na Gupy, coletadas automaticamente. Site independente, sem vínculo com a Gupy.<br />Ao clicar em uma vaga você é levado à página oficial para se candidatar. Registramos dados de uso anônimos (sem nome, e-mail ou IP) para melhorar o site.</p>
        </div>
      </div>
    </div>
  );
}
