'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';

const REGIOES = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];
const PERIODOS = [[7, '7 dias'], [30, '30 dias'], [90, '90 dias']];
const AGRUPAR = { dia: 'dia', semana: 'semana', mes: 'mês', dow: 'dia da semana', util: 'dia útil × fim de semana' };
const DOW = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const STATUS = { ok: ['OK', 'ok'], erro_gupy: ['Erro na Gupy', 'erro'] };

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR');
const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const somaDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const duracao = (ms) => { const s = Math.round((ms || 0) / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function delta(a, b) {
  if (!b) return null;
  const p = ((a - b) / b) * 100;
  return { sobe: p >= 0, txt: `${Math.abs(p).toFixed(0)}%` };
}

/** Agrupa a série diária (dia, semana, mês, dia da semana ou útil × fim de semana). */
function agrupar(serie, modo) {
  const mapa = new Map();
  for (const r of serie) {
    const d = new Date(`${r.dia}T12:00:00Z`);
    const dow = (d.getUTCDay() + 6) % 7; // 0 = segunda
    let k; let rotulo; let titulo;
    if (modo === 'dia') { k = r.dia; rotulo = `${r.dia.slice(8, 10)}/${r.dia.slice(5, 7)}`; titulo = `${DOW[dow]} ${rotulo}`; }
    else if (modo === 'semana') { const s = somaDias(r.dia, -dow); k = s; rotulo = `${s.slice(8, 10)}/${s.slice(5, 7)}`; titulo = `Semana de ${rotulo}`; }
    else if (modo === 'mes') { k = r.dia.slice(0, 7); rotulo = `${MES[d.getUTCMonth()]}/${r.dia.slice(2, 4)}`; titulo = rotulo; }
    else if (modo === 'dow') { k = String(dow); rotulo = DOW[dow]; titulo = `${rotulo} (média por dia)`; }
    else { k = dow >= 5 ? 'b' : 'a'; rotulo = dow >= 5 ? 'Fim de semana' : 'Dias úteis'; titulo = `${rotulo} (média por dia)`; }
    if (!mapa.has(k)) mapa.set(k, { k, rotulo, titulo, n: 0, vagas: 0, mobile: 0, desktop: 0, visitas: 0 });
    const b = mapa.get(k);
    b.n += 1; b.vagas += r.vagas; b.mobile += r.mobile; b.desktop += r.desktop; b.visitas += r.visitas;
  }
  const media = modo === 'dow' || modo === 'util';
  return [...mapa.values()].sort((a, b) => (a.k < b.k ? -1 : 1)).map((b) => {
    const f = media ? 1 / b.n : 1;
    return { ...b, vagas: b.vagas * f, mobile: b.mobile * f, desktop: b.desktop * f, visitas: b.visitas * f };
  });
}

function baixarCsv(serie) {
  const cab = 'dia;vagas_publicadas;visitas;visitantes;visitantes_celular;visitantes_computador;buscas;cliques';
  const linhas = serie.map((r) => [r.dia, r.vagas, r.visitas, r.visitantes, r.mobile, r.desktop, r.buscas, r.cliques].join(';'));
  const blob = new Blob([`\uFEFF${[cab, ...linhas].join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `vagas-gupy-painel-${hojeBR()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Logo() {
  return (
    <div className="adm-logo" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 12l6-6" /></svg>
    </div>
  );
}

function Login({ onEnviado, enviado, email, setEmail }) {
  const [enviando, setEnviando] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    if (!email.trim()) return;
    setEnviando(true);
    try { await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) }); } catch { /* resposta é sempre igual */ }
    setEnviando(false);
    onEnviado();
  }
  return (
    <div className="adm-login-page">
      <header className="adm-top"><div className="adm-brand"><Logo /><span className="grotesk">Vagas Gupy</span></div><a className="adm-link" href="/">Voltar ao site</a></header>
      <main className="adm-login-wrap">
        <form className="adm-login" onSubmit={enviar}>
          <div className="adm-lock" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2F5BEA" strokeWidth="2" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></svg></div>
          <div>
            <h1 className="grotesk">Área administrativa</h1>
            <p>Digite seu e-mail. Se ele estiver autorizado, você recebe um link para entrar, sem senha.</p>
          </div>
          {enviado ? (
            <p className="adm-ok" role="status">Pronto. Se <b>{email}</b> estiver autorizado, o link chega em instantes. Confira também o spam. O link vale por 1 hora.</p>
          ) : (
            <>
              <label className="adm-field">E-mail
                <input type="email" required autoComplete="email" placeholder="voce@exemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button className="adm-btn" type="submit" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar link de acesso'}</button>
            </>
          )}
          <p className="adm-muted">Só e-mails cadastrados como administradores entram.</p>
        </form>
      </main>
    </div>
  );
}

function Barras({ itens, campos, cores, altura, sufixo }) {
  const max = Math.max(1, ...itens.map((b) => campos.reduce((s, c) => s + b[c], 0)));
  const cada = itens.length > 16 ? Math.ceil(itens.length / 8) : 1;
  const gap = itens.length > 40 ? 2 : itens.length > 16 ? 3 : 8;
  return (
    <div className="adm-chart">
      <div className="adm-bars" style={{ height: altura, gap }}>
        {itens.map((b) => {
          const total = campos.reduce((s, c) => s + b[c], 0);
          return (
            <div className="adm-bar" key={b.k} title={`${b.titulo}: ${fmt(total)}${sufixo || ''}`}>
              <span className="adm-tip">{b.titulo}: {fmt(total)}{sufixo || ''}</span>
              {[...campos].reverse().map((c, i) => (
                <div key={c} className="adm-fill" style={{ height: `${(b[c] / max) * 100}%`, background: cores[campos.length - 1 - i], borderRadius: i === 0 ? '4px 4px 0 0' : 0 }} />
              ))}
            </div>
          );
        })}
      </div>
      <div className="adm-axis" style={{ gap }}>
        {itens.map((b, i) => <span key={b.k}>{i % cada === 0 ? b.rotulo : ''}</span>)}
      </div>
    </div>
  );
}

function Kpi({ rotulo, valor, d, nota }) {
  return (
    <div className="adm-kpi">
      <span className="adm-kpi-l">{rotulo}</span>
      <span className="adm-kpi-v grotesk">{valor}</span>
      {d && <span className={d.sobe ? 'adm-up' : 'adm-down'}>{d.sobe ? '▲' : '▼'} {d.txt} <span className="adm-muted">vs período anterior</span></span>}
      {nota && <span className="adm-muted">{nota}</span>}
    </div>
  );
}

export default function Admin() {
  const sb = useMemo(() => supabaseAdmin(), []);
  const [fase, setFase] = useState('carregando'); // carregando | login | negado | ok
  const [enviado, setEnviado] = useState(false);
  const [email, setEmail] = useState('');
  const [usuario, setUsuario] = useState(null);

  const [periodo, setPeriodo] = useState(30);
  const [custom, setCustom] = useState(null); // { de, ate }
  const [rascunho, setRascunho] = useState({ de: '', ate: '' });
  const [abrirCustom, setAbrirCustom] = useState(false);
  const [modo, setModo] = useState('dia');
  const [diaTipo, setDiaTipo] = useState('todos');
  const [regiao, setRegiao] = useState('');
  const [uf, setUf] = useState('');
  const [cidade, setCidade] = useState('');
  const [semRobos, setSemRobos] = useState(true);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);

  const [estados, setEstados] = useState([]);
  const [cidades, setCidades] = useState([]);
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  // Sessão do login
  useEffect(() => {
    if (!sb) { setFase('login'); return undefined; }
    sb.auth.getSession().then(({ data }) => { setUsuario(data.session?.user || null); setFase(data.session ? 'ok' : 'login'); });
    const { data: sub } = sb.auth.onAuthStateChange((_ev, sessao) => { setUsuario(sessao?.user || null); setFase(sessao ? 'ok' : 'login'); });
    return () => sub.subscription.unsubscribe();
  }, [sb]);

  const intervalo = useMemo(() => {
    if (custom) return custom;
    const ate = hojeBR();
    return { de: somaDias(ate, -(periodo - 1)), ate };
  }, [periodo, custom]);

  const estadoSel = estados.find((e) => e.uf === uf);

  // Estados (com região) e cidades do estado escolhido
  useEffect(() => {
    if (fase !== 'ok' || !sb || estados.length) return;
    sb.from('estados_br').select('nome,uf,regiao').order('nome').then(({ data }) => setEstados(data || []));
  }, [fase, sb, estados.length]);
  useEffect(() => {
    if (!sb || !estadoSel) { setCidades([]); return; }
    sb.rpc('cidades_por_estado', { uf: estadoSel.nome }).then(({ data }) => setCidades((data || []).map((r) => r.cidade)));
  }, [sb, estadoSel]);

  const carregar = useCallback(async () => {
    if (!sb || fase !== 'ok') return;
    setCarregando(true); setErro('');
    const { data, error } = await sb.rpc('admin_painel', {
      p_inicio: intervalo.de, p_fim: intervalo.ate, p_dia_tipo: diaTipo,
      p_regiao: regiao || null, p_uf: uf || null, p_cidade: cidade || null, p_sem_robos: semRobos,
    });
    setCarregando(false);
    if (error) {
      if (error.code === '42501' || /acesso negado|permission denied/i.test(error.message)) setFase('negado');
      else setErro('Não foi possível carregar os dados. Tente atualizar.');
      return;
    }
    setDados(data);
  }, [sb, fase, intervalo, diaTipo, regiao, uf, cidade, semRobos]);

  useEffect(() => { carregar(); }, [carregar]);

  async function sair() { if (sb) await sb.auth.signOut(); setDados(null); setEnviado(false); setFase('login'); }

  if (fase === 'carregando') return <div className="adm-center adm-muted">Carregando…</div>;
  if (fase === 'login') return <Login email={email} setEmail={setEmail} enviado={enviado} onEnviado={() => setEnviado(true)} />;
  if (fase === 'negado') {
    return (
      <div className="adm-center">
        <div className="adm-login">
          <h1 className="grotesk">Sem acesso</h1>
          <p>O e-mail <b>{usuario?.email}</b> não está autorizado a ver o painel.</p>
          <button className="adm-btn" type="button" onClick={sair}>Sair</button>
        </div>
      </div>
    );
  }

  const serie = dados?.serie || [];
  const buckets = agrupar(serie, modo);
  const media = modo === 'dow' || modo === 'util';
  const at = dados?.atual || { visitas: 0, visitantes: 0, buscas: 0, cliques: 0, mobile: 0, desktop: 0 };
  const an = dados?.anterior || null;
  const totDev = Math.max(1, at.mobile + at.desktop);
  const onde = cidade ? `${cidade} – ${uf}` : uf ? estadoSel?.nome || uf : regiao ? `Região ${regiao}` : 'Brasil inteiro';
  const diaTxt = diaTipo === 'uteis' ? ' · só dias úteis' : diaTipo === 'fds' ? ' · só fim de semana' : '';
  const dias = (new Date(`${intervalo.ate}T12:00:00Z`) - new Date(`${intervalo.de}T12:00:00Z`)) / 86400000 + 1;
  const c = dados?.consultas || 0;
  const f = dados?.filtros || {};
  const ufsDaRegiao = estados.filter((e) => !regiao || e.regiao === regiao);
  const maxLocal = Math.max(1, ...(dados?.locais || []).map((l) => l.vagas));
  const totLocal = (dados?.locais || []).reduce((s, l) => s + l.vagas, 0) || 1;
  const nomeLocal = (l) => (dados?.nivel === 'regiao' && l.chave === 'Não informada' ? 'Sem estado (remoto ou não informado)' : dados?.nivel === 'estado' ? `${l.nome} (${l.chave})` : l.nome);

  function clicarLocal(l) {
    if (dados?.nivel === 'regiao' && REGIOES.includes(l.chave)) { setRegiao(l.chave); setUf(''); setCidade(''); }
    else if (dados?.nivel === 'estado') { setUf(l.chave); setCidade(''); }
    else if (dados?.nivel === 'cidade' && l.chave !== 'Não informada') setCidade(l.chave);
  }

  const migalhas = [{ rotulo: 'Brasil', ir: () => { setRegiao(''); setUf(''); setCidade(''); } }];
  if (regiao) migalhas.push({ rotulo: regiao, ir: () => { setUf(''); setCidade(''); } });
  if (uf) migalhas.push({ rotulo: estadoSel?.nome || uf, ir: () => setCidade('') });
  if (cidade) migalhas.push({ rotulo: cidade, ir: () => {} });

  const filtrosUsados = [
    ['Cargo digitado', f.cargo], ['Estado', f.estado], ['Cidade', f.cidade], ['Última hora', f.ultima_hora],
    ['Últimas 12h', f.ultimas_12h], ['Últimas 24h', f.ultimas_24h], ['Período personalizado', f.personalizado], ['Modelo de trabalho', f.modelo],
  ].filter(([, v]) => v !== undefined).sort((a, b) => b[1] - a[1]);

  const saude = dados?.saude || {};
  const ultimaMin = saude.ultima ? Math.round((Date.now() - new Date(saude.ultima)) / 60000) : null;
  const coletorOk = ultimaMin !== null && ultimaMin <= 30;

  return (
    <div className="adm">
      <header className="adm-top">
        <div className="adm-brand"><Logo /><span className="grotesk">Vagas Gupy</span><span className="adm-badge">ADMIN</span></div>
        <div className="adm-top-r">
          <span className="adm-status"><span className={coletorOk ? 'adm-dot' : 'adm-dot off'} /><span><b>{coletorOk ? 'Coletor OK' : 'Coletor parado'}</b>{ultimaMin !== null && ` · última coleta há ${ultimaMin} min`}</span></span>
          <a className="adm-link" href="/">Ver o site</a>
          <button className="adm-link adm-plain" type="button" onClick={sair}>Sair</button>
        </div>
      </header>

      <main className="adm-wrap">
        <div className="adm-head">
          <div>
            <h1 className="grotesk">Painel do projeto</h1>
            <p className="adm-muted">Uso do site, vagas coletadas e saúde do coletor · {usuario?.email}</p>
          </div>
          <div className="adm-head-r">
            <button className="adm-btn ghost" type="button" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
            <button className="adm-btn ghost" type="button" onClick={() => baixarCsv(serie)} disabled={!serie.length}>Exportar CSV</button>
          </div>
        </div>

        <section className="adm-filters" aria-label="Filtros">
          <div className="adm-frow">
            <div className="adm-group">
              <span className="adm-label">Período</span>
              {PERIODOS.map(([n, r]) => (
                <button key={n} type="button" className={!custom && periodo === n ? 'adm-pill on' : 'adm-pill'} onClick={() => { setCustom(null); setPeriodo(n); setAbrirCustom(false); }}>{r}</button>
              ))}
              <span className="adm-anchor">
                <button type="button" className={custom ? 'adm-pill on' : 'adm-pill'} aria-expanded={abrirCustom} onClick={() => { setRascunho(custom || intervalo); setAbrirCustom(!abrirCustom); }}>
                  {custom ? `${custom.de.slice(8)}/${custom.de.slice(5, 7)} → ${custom.ate.slice(8)}/${custom.ate.slice(5, 7)}` : 'Personalizado'}
                </button>
                {abrirCustom && (
                  <div className="adm-pop" role="dialog" aria-label="Período personalizado">
                    <label>De<input type="date" value={rascunho.de} max={rascunho.ate || hojeBR()} onChange={(e) => setRascunho({ ...rascunho, de: e.target.value })} /></label>
                    <label>Até<input type="date" value={rascunho.ate} min={rascunho.de} max={hojeBR()} onChange={(e) => setRascunho({ ...rascunho, ate: e.target.value })} /></label>
                    <div className="adm-pop-a">
                      <button className="adm-btn ghost" type="button" onClick={() => setAbrirCustom(false)}>Cancelar</button>
                      <button className="adm-btn" type="button" disabled={!rascunho.de || !rascunho.ate || rascunho.de > rascunho.ate} onClick={() => { setCustom(rascunho); setAbrirCustom(false); }}>Aplicar</button>
                    </div>
                  </div>
                )}
              </span>
            </div>
            <button className="adm-toggle" type="button" aria-expanded={filtrosAbertos} onClick={() => setFiltrosAbertos(!filtrosAbertos)}>
              Filtros e agrupamento <span className="adm-chip">{AGRUPAR[modo]} · {cidade || uf || regiao || 'Brasil'}</span>
            </button>
          </div>

          <div className={filtrosAbertos ? 'adm-extra open' : 'adm-extra'}>
            <div className="adm-frow">
              <label className="adm-inline"><span className="adm-label">Agrupar por</span>
                <select className="adm-sel" value={modo} onChange={(e) => setModo(e.target.value)}>
                  {Object.entries(AGRUPAR).map(([k, v]) => <option key={k} value={k}>{v.charAt(0).toUpperCase() + v.slice(1)}</option>)}
                </select>
              </label>
              <label className="adm-inline"><span className="adm-label">Dias</span>
                <select className="adm-sel" value={diaTipo} onChange={(e) => setDiaTipo(e.target.value)}>
                  <option value="todos">Todos os dias</option><option value="uteis">Só dias úteis</option><option value="fds">Só fim de semana</option>
                </select>
              </label>
              <label className="adm-check"><input type="checkbox" checked={semRobos} onChange={(e) => setSemRobos(e.target.checked)} /> Excluir acessos automáticos (robôs)</label>
            </div>
            <div className="adm-frow adm-sep">
              <div className="adm-group adm-wrapg">
                <span className="adm-label">Região</span>
                {['', ...REGIOES].map((r) => (
                  <button key={r || 'todas'} type="button" className={regiao === r ? 'adm-pill on' : 'adm-pill'} onClick={() => { setRegiao(r); setUf(''); setCidade(''); }}>{r || 'Todas'}</button>
                ))}
              </div>
              <label className="adm-grow"><span className="sr">Estado</span>
                <select className="adm-sel" value={uf} onChange={(e) => { const v = e.target.value; setUf(v); setCidade(''); if (v) setRegiao(estados.find((x) => x.uf === v)?.regiao || ''); }}>
                  <option value="">{regiao ? `Todos os estados do ${regiao}` : 'Todos os estados'}</option>
                  {ufsDaRegiao.map((e) => <option key={e.uf} value={e.uf}>{e.nome} ({e.uf})</option>)}
                </select>
              </label>
              <label className="adm-grow"><span className="sr">Cidade</span>
                <select className="adm-sel" value={cidade} disabled={!uf} onChange={(e) => setCidade(e.target.value)}>
                  <option value="">{uf ? `Todas as cidades de ${uf}` : 'Escolha um estado'}</option>
                  {cidades.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
              <button className="adm-btn link" type="button" onClick={() => { setRegiao(''); setUf(''); setCidade(''); }}>Limpar local</button>
            </div>
          </div>
        </section>

        {erro && <p className="adm-err" role="alert">{erro}</p>}

        <div className={carregando ? 'adm-body loading' : 'adm-body'}>
          <div className="adm-kpis">
            <Kpi rotulo="Visitas" valor={fmt(at.visitas)} d={an && delta(at.visitas, an.visitas)} />
            <Kpi rotulo="Visitantes únicos" valor={fmt(at.visitantes)} d={an && delta(at.visitantes, an.visitantes)} />
            <Kpi rotulo="Buscas" valor={fmt(at.buscas)} d={an && delta(at.buscas, an.buscas)} />
            <Kpi rotulo="Cliques em vagas" valor={fmt(at.cliques)} d={an && delta(at.cliques, an.cliques)} />
            <Kpi rotulo="Cliques por visita" valor={(at.visitas ? at.cliques / at.visitas : 0).toFixed(2).replace('.', ',')} nota="Quanto maior, mais útil a lista" />
            <Kpi rotulo="Vagas publicadas" valor={fmt(dados?.vagas_atual)} d={delta(dados?.vagas_atual || 0, dados?.vagas_anterior || 0)} nota={dias > 30 ? 'O banco guarda só 30 dias de vagas' : onde} />
          </div>
          {semRobos && dados?.robos_excluidos > 0 && <p className="adm-muted adm-small">{dados.robos_excluidos} sessão(ões) automática(s) excluída(s) dos números de uso.</p>}

          <div className="adm-grid">
            <section className="adm-card span2">
              <div className="adm-ch">
                <div><h2>Vagas publicadas por {AGRUPAR[modo]}</h2><p className="adm-muted">{onde}{diaTxt}{media ? ' · média por dia' : ''}</p></div>
              </div>
              <Barras itens={buckets} campos={['vagas']} cores={['#2F5BEA']} altura={220} />
            </section>

            <section className="adm-card">
              <div><h2>Tipo de dispositivo</h2><p className="adm-muted">Visitantes no período</p></div>
              <div className="adm-split"><div style={{ width: `${pct(at.mobile, totDev)}%`, background: '#2F5BEA' }} /><div style={{ width: `${pct(at.desktop, totDev)}%`, background: '#F59E0B' }} /></div>
              <div className="adm-leg"><span className="adm-sq" style={{ background: '#2F5BEA' }} /><span>Celular</span><b>{pct(at.mobile, totDev)}%</b><span className="adm-muted">{fmt(at.mobile)}</span></div>
              <div className="adm-leg"><span className="adm-sq" style={{ background: '#F59E0B' }} /><span>Computador</span><b>{pct(at.desktop, totDev)}%</b><span className="adm-muted">{fmt(at.desktop)}</span></div>
              <p className="adm-muted adm-small">Celular = tela de até 760 px de largura (tablets em pé entram como celular).</p>
            </section>

            <section className="adm-card span2">
              <div className="adm-ch">
                <div><h2>Visitantes por {AGRUPAR[modo]}</h2><p className="adm-muted">{semRobos ? 'Sem acessos automáticos' : 'Com acessos automáticos'}{diaTxt}{media ? ' · média por dia' : ''} · não muda com o filtro de local</p></div>
                <div className="adm-legs"><span><span className="adm-sq" style={{ background: '#2F5BEA' }} />Celular</span><span><span className="adm-sq" style={{ background: '#F59E0B' }} />Computador</span></div>
              </div>
              <Barras itens={buckets} campos={['mobile', 'desktop']} cores={['#2F5BEA', '#F59E0B']} altura={200} sufixo=" visitantes" />
            </section>

            <section className="adm-card">
              <div><h2>Termos mais buscados</h2><p className="adm-muted">O que as pessoas digitam na busca</p></div>
              {(dados?.termos || []).length === 0 && <p className="adm-muted">Nenhuma busca por cargo no período.</p>}
              {(dados?.termos || []).map((t) => (
                <div className="adm-term" key={t.termo}>
                  <div><span>{t.termo}</span><b>{fmt(t.buscas)}</b></div>
                  <div className="adm-track"><div style={{ width: `${(t.buscas / (dados.termos[0]?.buscas || 1)) * 100}%` }} /></div>
                  {t.sem_resultado > 0 && <span className="adm-warn">{t.sem_resultado} sem resultado</span>}
                </div>
              ))}
            </section>

            <section className="adm-card span2">
              <div className="adm-ch">
                <div><h2>Vagas por local</h2><p className="adm-muted">Clique numa linha para descer de região para estado e de estado para cidade</p></div>
                <nav className="adm-crumbs" aria-label="Nível do local">
                  {migalhas.map((m, i) => (i < migalhas.length - 1
                    ? <span key={m.rotulo}><button type="button" onClick={m.ir}>{m.rotulo}</button><span aria-hidden="true">›</span></span>
                    : <b key={m.rotulo}>{m.rotulo}</b>))}
                </nav>
              </div>
              <div className="adm-scroll">
                <table className="adm-table">
                  <thead><tr><th scope="col" style={{ width: '38%' }}>{dados?.nivel === 'cidade' ? 'Cidade' : dados?.nivel === 'estado' ? 'Estado' : 'Região'}</th><th scope="col" style={{ width: '16%' }} className="r">Vagas</th><th scope="col" style={{ width: '12%' }} className="r">% do total</th><th scope="col" style={{ width: '34%' }} className="hide-m">Participação</th></tr></thead>
                  <tbody>
                    {(dados?.locais || []).map((l) => (
                      <tr key={l.chave}>
                        <th scope="row"><button type="button" onClick={() => clicarLocal(l)}>{nomeLocal(l)}{cidade === l.chave && <span className="adm-tag">filtro</span>}</button></th>
                        <td className="r">{fmt(l.vagas)}</td>
                        <td className="r">{((l.vagas / totLocal) * 100).toFixed(1).replace('.', ',')}%</td>
                        <td className="hide-m"><div className="adm-track"><div style={{ width: `${(l.vagas / maxLocal) * 100}%` }} /></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {dados?.nivel === 'cidade' && <p className="adm-muted adm-small">Mostra as 20 cidades com mais vagas do estado.</p>}
            </section>

            <section className="adm-card">
              <div><h2>Filtros mais usados no site</h2><p className="adm-muted">% das {fmt(c)} buscas que usaram cada filtro</p></div>
              {filtrosUsados.map(([r, v]) => <div className="adm-row" key={r}><span>{r}</span><b>{pct(v, c)}%</b></div>)}
              {(dados?.estados_filtrados || []).length > 0 && (
                <div className="adm-subbox">
                  <span className="adm-label">Estados mais filtrados</span>
                  {dados.estados_filtrados.map((e) => <div className="adm-row" key={e.estado}><span>{e.estado}</span><b>{pct(e.usos, c)}%</b></div>)}
                </div>
              )}
            </section>

            <section className="adm-card span2">
              <div><h2>Logs do coletor</h2><p className="adm-muted">Últimas execuções · roda a cada 5 minutos</p></div>
              <div className="adm-scroll">
                <table className="adm-table adm-logs">
                  <thead><tr><th scope="col" style={{ width: '18%' }}>Horário</th><th scope="col" style={{ width: '16%' }}>Status</th><th scope="col" style={{ width: '14%' }} className="r">Vagas novas</th><th scope="col" style={{ width: '14%' }} className="r">No Telegram</th><th scope="col" style={{ width: '14%' }} className="r">Duração</th><th scope="col" style={{ width: '24%' }}>Observação</th></tr></thead>
                  <tbody>
                    {(dados?.execucoes || []).map((x) => {
                      const st = STATUS[x.status] || [x.status, 'erro'];
                      const lento = x.status === 'ok' && x.duracao_ms > 120000;
                      return (
                        <tr key={x.iniciada_em}>
                          <td>{dataHora(x.iniciada_em)}</td>
                          <td><span className={`adm-st ${lento ? 'lento' : st[1]}`}>{lento ? 'Lento' : st[0]}</span></td>
                          <td className="r">{fmt(x.vagas_novas)}</td>
                          <td className="r">{fmt(x.telegram_enviadas)}</td>
                          <td className="r">{duracao(x.duracao_ms)}</td>
                          <td className="adm-muted">{x.erro || (x.carga_inicial ? 'Carga inicial' : '')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="adm-card">
              <div><h2>Saúde nas últimas 24h</h2><p className="adm-muted">Coletor e erros do site</p></div>
              <div className="adm-mini">
                <div><span>Execuções (esperado: 288)</span><b>{fmt(saude.execucoes)}</b></div>
                <div><span>Com erro</span><b className={saude.com_erro ? 'adm-red' : ''}>{fmt(saude.com_erro)}</b></div>
                <div><span>Duração média</span><b>{duracao(saude.duracao_media_ms)}</b></div>
                <div><span>Maior pausa</span><b>{fmt(saude.maior_pausa_min)} min</b></div>
              </div>
              <span className="adm-label">Erros recentes do site</span>
              {(dados?.erros_site || []).length === 0 && <p className="adm-muted">Nenhum erro registrado.</p>}
              {(dados?.erros_site || []).map((e) => (
                <div className="adm-errbox" key={e.criado_em}><b>{e.dados?.etapa === 'lista' ? 'Falha ao carregar vagas' : `Erro no site${e.dados?.etapa ? ` (${e.dados.etapa})` : ''}`}{e.dados?.codigo ? ` · código ${e.dados.codigo}` : ''}</b><span className="adm-muted">{dataHora(e.criado_em)} · {e.dispositivo === 'mobile' ? 'celular' : 'computador'}</span></div>
              ))}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
