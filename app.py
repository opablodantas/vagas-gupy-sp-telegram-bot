import os
import sys
import html
import time
import signal
import logging
from logging.handlers import RotatingFileHandler
from datetime import datetime, timedelta, timezone

import requests
from dotenv import load_dotenv

# --- 1. CONFIGURAÇÕES ---
DIRETORIO_ATUAL = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(DIRETORIO_ATUAL, '.env'))

# Supabase (banco que alimenta o site, evita vagas repetidas e guarda os logs)
SUPABASE_URL = (os.getenv("SUPABASE_URL") or "").rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_SECRET_KEY")  # chave secreta (service_role). Nunca publique.

# Telegram (opcional: sem token/chat, o bot só alimenta o site)
TOKEN = os.getenv("TELEGRAM_TOKEN")
CHAT_ID = os.getenv("CHAT_ID_GRUPO")
TELEGRAM_ATIVO = bool(TOKEN and CHAT_ID)

# Intervalo entre consultas à Gupy, em minutos
INTERVALO_MINUTOS = max(1, int(os.getenv("INTERVALO_MINUTOS", "5")))

# Coleta: vazio = todos os estados (o site mostra o Brasil inteiro)
ESTADO_BUSCA = (os.getenv("ESTADO_BUSCA") or "").strip()
# Telegram: só as vagas deste estado vão para o grupo (vazio = todas)
ESTADO_TELEGRAM = (os.getenv("ESTADO_TELEGRAM", "São Paulo") or "").strip()
NOME_FILTRO = os.getenv("NOME_FILTRO", ESTADO_TELEGRAM.upper() or "BRASIL")

# API pública do portal da Gupy (a mesma que o site portal.gupy.io usa).
# A antiga (employability-portal.gupy.io/api/v1/jobs) foi desativada pela Gupy (responde 404).
GUPY_API_URL = os.getenv("GUPY_API_URL", "https://portal.gupy.io/api/job-search/jobs")
POR_PAGINA = 50
LIMITE_GUPY = 10000        # a API não pagina além de 10.000 resultados por busca
LIMITE_VELHAS = 20          # para a varredura após 20 vagas seguidas já conhecidas
PAGINA_MAXIMA = 10          # ciclo normal: até 500 vagas mais recentes
CARGA_MAX_PAGINAS = 600     # carga inicial: até 30.000 vagas...
CARGA_DIAS = 30             # ...ou até chegar em vagas com mais de 30 dias

TRADUCAO_MODELO = {"on-site": "Presencial", "hybrid": "Híbrido", "remote": "Remoto"}
TRADUCAO_TIPO_VAGA = {
    "vacancy_type_effective": "Efetivo",
    "vacancy_type_apprentice": "Jovem Aprendiz",
    "vacancy_type_internship": "Estágio",
    "vacancy_type_temporary": "Temporário",
    "vacancy_type_freelancer": "Freelancer",
}

# --- 2. LOGS (tela + arquivo logs/bot.log com rotação: 5 arquivos de 5 MB) ---
os.makedirs(os.path.join(DIRETORIO_ATUAL, "logs"), exist_ok=True)
log = logging.getLogger("vagas")
log.setLevel(logging.INFO)
_fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%Y-%m-%d %H:%M:%S")
for _h in (logging.StreamHandler(sys.stdout),
           RotatingFileHandler(os.path.join(DIRETORIO_ATUAL, "logs", "bot.log"),
                               maxBytes=5 * 1024 * 1024, backupCount=5, encoding="utf-8")):
    _h.setFormatter(_fmt)
    log.addHandler(_h)

executando = True


# --- 3. TELEGRAM ---
def enviar_mensagem_telegram(mensagem, sem_preview=False):
    if not TELEGRAM_ATIVO:
        return False
    try:
        for tentativa in range(2):
            r = requests.post(
                f"https://api.telegram.org/bot{TOKEN}/sendMessage",
                json={"chat_id": CHAT_ID, "text": mensagem, "parse_mode": "HTML",
                      "disable_web_page_preview": sem_preview},
                timeout=10,
            )
            if r.status_code != 429 or tentativa == 1:
                break
            # Limite do Telegram: espera o tempo pedido e tenta de novo uma vez
            try:
                espera = int(r.json().get("parameters", {}).get("retry_after", 30))
            except Exception:
                espera = 30
            log.warning(f"Telegram pediu para esperar {espera}s (limite de mensagens).")
            time.sleep(min(espera, 120))
        if r.status_code != 200:
            log.warning(f"Telegram respondeu {r.status_code}: {r.text[:200]}")
        return r.status_code == 200
    except Exception as e:
        log.error(f"Erro ao enviar para o Telegram: {e}")
        return False


def enviar_mensagem_manutencao():
    enviar_mensagem_telegram("⚠️ <b>MANUTENÇÃO</b>\n\nO robô de vagas está passando por manutenção no momento. Em breve retornaremos com as atualizações!")


def enviar_mensagem_retorno():
    enviar_mensagem_telegram("✅ <b>ROBÔ ATIVADO</b>\n\nManutenção concluída! O robô de vagas está funcionando normalmente novamente e continuará enviando as vagas disponíveis.")


# --- 4. INTERRUPÇÃO ---
def signal_handler(signum, frame):
    global executando
    log.info("🛑 Recebido sinal de interrupção. Encerrando o bot...")
    executando = False
    enviar_mensagem_manutencao()
    sys.exit(0)


signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)


# --- 5. SUPABASE (API REST) ---
def _headers_supabase(extra=None):
    h = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}", "Content-Type": "application/json"}
    if extra:
        h.update(extra)
    return h


def banco_vazio():
    """True se a tabela vagas ainda não tem nenhuma vaga (primeira execução)."""
    r = requests.get(f"{SUPABASE_URL}/rest/v1/vagas", headers=_headers_supabase(),
                     params={"select": "id", "limit": "1"}, timeout=15)
    r.raise_for_status()
    return len(r.json()) == 0


def links_ja_salvos(links):
    """Retorna o conjunto de links que já existem na tabela vagas (1 consulta por página)."""
    if not links:
        return set()
    lista = ",".join('"' + l.replace('"', '') + '"' for l in links)
    r = requests.get(f"{SUPABASE_URL}/rest/v1/vagas", headers=_headers_supabase(),
                     params={"select": "link", "link": f"in.({lista})"}, timeout=15)
    r.raise_for_status()
    return {row["link"] for row in r.json()}


def salvar_vagas(registros):
    """Insere vagas novas; se alguma já existir (link repetido), é ignorada."""
    if not registros:
        return
    r = requests.post(f"{SUPABASE_URL}/rest/v1/vagas", headers=_headers_supabase(
        {"Prefer": "resolution=ignore-duplicates,return=minimal"}),
        params={"on_conflict": "link"}, json=registros, timeout=30)
    r.raise_for_status()


def atualizar_status(vagas_novas):
    """Registra a hora da última varredura (o site mostra 'atualizado há X min')."""
    try:
        requests.patch(f"{SUPABASE_URL}/rest/v1/coletor_status", headers=_headers_supabase(
            {"Prefer": "return=minimal"}), params={"id": "eq.1"},
            json={"ultima_execucao": datetime.now(timezone.utc).isoformat(), "vagas_novas": vagas_novas},
            timeout=10)
    except Exception as e:
        log.warning(f"Não foi possível atualizar o status do coletor: {e}")


def registrar_execucao(resumo):
    """Grava o log do ciclo na tabela coletor_execucoes (base para análise)."""
    try:
        r = requests.post(f"{SUPABASE_URL}/rest/v1/coletor_execucoes", headers=_headers_supabase(
            {"Prefer": "return=minimal"}), json=resumo, timeout=10)
        if r.status_code >= 300:
            log.warning(f"Log do ciclo não foi gravado ({r.status_code}): {r.text[:200]}")
    except Exception as e:
        log.warning(f"Log do ciclo não foi gravado: {e}")


# --- 6. CONVERSÕES ---
def data_utc_iso(data_api):
    """Converte a publishedDate da Gupy (UTC) para ISO com fuso, aceito pelo Postgres."""
    if not data_api:
        return None
    try:
        limpa = data_api.replace("Z", "").split(".")[0]
        return datetime.strptime(limpa, "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).isoformat()
    except Exception:
        return None


def montar_registro(vaga):
    return {
        "link": vaga.get("jobUrl"),
        "titulo": vaga.get("name") or "Título Indisponível",
        "empresa": vaga.get("careerPageName") or None,
        "cidade": vaga.get("city") or None,
        "estado": vaga.get("state") or None,
        "modelo": vaga.get("workplaceType") if vaga.get("workplaceType") in TRADUCAO_MODELO else None,
        "tipo": TRADUCAO_TIPO_VAGA.get(vaga.get("type", ""), "Outros"),
        "pcd": bool(vaga.get("disabilities")),
        "publicada_em": data_utc_iso(vaga.get("publishedDate")) or datetime.now(timezone.utc).isoformat(),
    }


def mensagem_telegram(reg):
    e = lambda v: html.escape(str(v), quote=False)  # títulos com <, > ou & quebravam a mensagem
    try:
        brt = datetime.fromisoformat(reg["publicada_em"]) - timedelta(hours=3)
        data_f, hora_f = brt.strftime("%d/%m/%Y"), brt.strftime("%H:%M")
    except Exception:
        data_f, hora_f = "Sem data", "--:--"
    local = " - ".join(x for x in (reg['cidade'], reg['estado']) if x) or "Não informado"
    return (f"🎯 <b>VAGA GUPY - {e(NOME_FILTRO)}!</b>\n\n"
            f"💼 <b>Vaga:</b> {e(reg['titulo'])}\n"
            f"🏢 <b>Empresa:</b> {e(reg['empresa'] or 'Empresa não informada')}\n"
            f"📍 <b>Local:</b> {e(local)}\n"
            f"💻 <b>Modelo:</b> {TRADUCAO_MODELO.get(reg['modelo'] or '', 'Não informado')}\n"
            f"📄 <b>Tipo:</b> {reg['tipo']}\n"
            f"♿ <b>PCD:</b> {'Sim' if reg['pcd'] else 'Não informado'}\n"
            f"📅 <b>Data:</b> {data_f} às {hora_f}\n\n"
            f"🔗 <a href=\"{html.escape(reg['link'], quote=True)}\">Clique aqui para se candidatar na plataforma</a>")


# --- 7. VARREDURA DA GUPY ---
HEADERS_GUPY = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Origin': 'https://portal.gupy.io',
    'Referer': 'https://portal.gupy.io/',
}


class ErroGupy(Exception):
    def __init__(self, status, http_status=None, msg=""):
        super().__init__(msg)
        self.status, self.http_status = status, http_status


def ler_pagina(endpoint, offset):
    params = {'limit': POR_PAGINA, 'offset': offset}
    if ESTADO_BUSCA:
        params['state'] = ESTADO_BUSCA
    resposta = requests.get(endpoint, headers=HEADERS_GUPY, params=params, timeout=20)
    if resposta.status_code == 400 and offset + POR_PAGINA > LIMITE_GUPY:
        # A Gupy só pagina até 10.000 vagas por busca: aqui é o fim da lista, não um erro
        log.info(f"   🔚 Limite de paginação da Gupy atingido ({LIMITE_GUPY} vagas).")
        return []
    if resposta.status_code != 200:
        raise ErroGupy("erro_gupy", resposta.status_code, f"HTTP {resposta.status_code}")
    try:
        return resposta.json().get('data', [])
    except Exception:
        raise ErroGupy("bloqueado", resposta.status_code, "a Gupy não devolveu JSON (possível bloqueio)")


def buscar_vagas_gupy():
    inicio = datetime.now(timezone.utc)
    resumo = {"iniciada_em": inicio.isoformat(), "paginas_lidas": 0, "vagas_lidas": 0, "vagas_novas": 0,
              "telegram_enviadas": 0, "carga_inicial": False, "status": "ok", "http_status": None,
              "erro": None, "endpoint": GUPY_API_URL}
    try:
        carga = banco_vazio()
        resumo["carga_inicial"] = carga
        limite_paginas = CARGA_MAX_PAGINAS if carga else PAGINA_MAXIMA
        corte = inicio - timedelta(days=CARGA_DIAS)
        if carga:
            log.info(f"📦 Banco vazio: carga inicial das vagas dos últimos {CARGA_DIAS} dias (sem enviar ao Telegram).")
        log.info(f"🚀 Varrendo vagas: {ESTADO_BUSCA or 'todos os estados'}...")

        vagas_velhas = 0
        for pagina in range(1, limite_paginas + 1):
            if not executando:
                break
            offset = (pagina - 1) * POR_PAGINA
            try:
                lista = ler_pagina(GUPY_API_URL, offset)
            except requests.RequestException as e:
                raise ErroGupy("erro_gupy", None, f"falha de conexão com a Gupy: {e}")
            resumo["paginas_lidas"] += 1
            if not lista:
                log.info("   🔚 Não há mais vagas disponíveis nesta busca.")
                break

            # Se a coleta for de um estado só, descarta o que vier de outro estado
            registros = [montar_registro(v) for v in lista
                         if v.get('jobUrl') and (not ESTADO_BUSCA or v.get('state') == ESTADO_BUSCA)]
            resumo["vagas_lidas"] += len(registros)
            existentes = links_ja_salvos([r["link"] for r in registros])

            novos, chegou_no_corte = [], False
            for reg in registros:
                if carga and datetime.fromisoformat(reg["publicada_em"]) < corte:
                    chegou_no_corte = True
                    break
                if reg["link"] in existentes:
                    vagas_velhas += 1
                    if not carga and vagas_velhas >= LIMITE_VELHAS:
                        break
                else:
                    vagas_velhas = 0
                    novos.append(reg)

            salvar_vagas(novos)
            resumo["vagas_novas"] += len(novos)
            log.info(f"   📄 Página {pagina}: {len(registros)} lidas, {len(novos)} novas.")

            if not carga:
                for reg in novos:
                    if not executando:
                        break
                    if ESTADO_TELEGRAM and reg["estado"] != ESTADO_TELEGRAM:
                        continue
                    if enviar_mensagem_telegram(mensagem_telegram(reg), sem_preview=True):
                        resumo["telegram_enviadas"] += 1
                        log.info(f"✅ Telegram: {reg['titulo'][:50]}")
                        time.sleep(2)

            if chegou_no_corte:
                log.info(f"   🛑 Chegou em vagas com mais de {CARGA_DIAS} dias. Carga inicial concluída.")
                break
            if not carga and vagas_velhas >= LIMITE_VELHAS:
                log.info(f"   🛑 {LIMITE_VELHAS} vagas seguidas já conhecidas. Fim da varredura.")
                break
            if carga:
                time.sleep(1)  # carga inicial: uma página por segundo, para não sobrecarregar a Gupy

    except ErroGupy as e:
        resumo.update(status=e.status, http_status=e.http_status, erro=str(e))
        log.error(f"🛑 Erro na Gupy: {e}")
    except requests.HTTPError as e:
        resp = getattr(e, "response", None)
        resumo.update(status="erro_supabase", http_status=getattr(resp, "status_code", None),
                      erro=f"{e} {getattr(resp, 'text', '')[:500]}")
        log.error(f"⚠️ Erro no Supabase: {resumo['erro']}")
    except Exception as e:
        resumo.update(status="erro", erro=str(e)[:2000])
        log.exception("⚠️ Erro inesperado no ciclo")

    fim = datetime.now(timezone.utc)
    resumo["finalizada_em"] = fim.isoformat()
    resumo["duracao_ms"] = int((fim - inicio).total_seconds() * 1000)
    if resumo["status"] == "ok":
        atualizar_status(resumo["vagas_novas"])
    registrar_execucao(resumo)
    log.info(f"✅ Ciclo finalizado: {resumo['vagas_novas']} novas, {resumo['telegram_enviadas']} no Telegram, "
             f"status={resumo['status']}, {resumo['duracao_ms']} ms.")
    return resumo


# --- 8. LOOP PRINCIPAL ---
def main():
    if not SUPABASE_URL or not SUPABASE_KEY:
        log.error("❌ SUPABASE_URL ou SUPABASE_SECRET_KEY não encontrados no arquivo .env!")
        return 1

    # Modo agendado (GitHub Actions): roda um ciclo e encerra, sem mensagens de manutenção no grupo
    if "--uma-vez" in sys.argv:
        log.info(f"🤖 Execução única | coleta: {ESTADO_BUSCA or 'todos os estados'} | "
                 f"Telegram: {'ativado para ' + (ESTADO_TELEGRAM or 'todos') if TELEGRAM_ATIVO else 'desativado'}")
        resumo = buscar_vagas_gupy()
        return 0 if resumo["status"] == "ok" else 1

    log.info("🤖 Bot de vagas Gupy iniciado!")
    log.info(f"📌 Coletando vagas de: {ESTADO_BUSCA or 'todos os estados'}")
    log.info(f"📨 Telegram recebe vagas de: {ESTADO_TELEGRAM or 'todos os estados'}")
    log.info(f"⏰ Verificando novas vagas a cada {INTERVALO_MINUTOS} minuto(s)")
    log.info(f"💬 Telegram: {'ativado' if TELEGRAM_ATIVO else 'desativado (só alimenta o site)'}")

    enviar_mensagem_retorno()
    ciclo = 0
    while executando:
        ciclo += 1
        log.info(f"🔄 CICLO #{ciclo}")
        try:
            buscar_vagas_gupy()
        except Exception:
            log.exception(f"❌ Erro crítico no ciclo #{ciclo}")
        log.info(f"⏳ Aguardando {INTERVALO_MINUTOS} minuto(s) até a próxima verificação...")
        for _ in range(INTERVALO_MINUTOS * 60):
            if not executando:
                break
            time.sleep(1)


if __name__ == '__main__':
    sys.exit(main() or 0)
