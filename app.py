import os
import time
import signal
import sys
from datetime import datetime, timedelta, timezone

import requests
from dotenv import load_dotenv

# --- 1. CONFIGURAÇÕES ---
DIRETORIO_ATUAL = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(DIRETORIO_ATUAL, '.env'))

# Supabase (banco que alimenta o site e evita vagas repetidas)
SUPABASE_URL = (os.getenv("SUPABASE_URL") or "").rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_SECRET_KEY")  # chave secreta (service_role). Nunca publique.

# Telegram (opcional: sem token/chat, o bot só alimenta o site)
TOKEN = os.getenv("TELEGRAM_TOKEN")
CHAT_ID = os.getenv("CHAT_ID_GRUPO")
TELEGRAM_ATIVO = bool(TOKEN and CHAT_ID)

# Intervalo entre consultas à Gupy, em minutos
INTERVALO_MINUTOS = max(1, int(os.getenv("INTERVALO_MINUTOS", "5")))

ESTADO_BUSCA = os.getenv("ESTADO_BUSCA", "São Paulo")
NOME_FILTRO = os.getenv("NOME_FILTRO", "SÃO PAULO")

LIMITE_VELHAS = 20   # para a varredura após 20 vagas seguidas já conhecidas
PAGINA_MAXIMA = 35
POR_PAGINA = 10

TRADUCAO_MODELO = {"on-site": "Presencial", "hybrid": "Híbrido", "remote": "Remoto"}
TRADUCAO_TIPO_VAGA = {
    "vacancy_type_effective": "Efetivo",
    "vacancy_type_apprentice": "Jovem Aprendiz",
    "vacancy_type_internship": "Estágio",
    "vacancy_type_temporary": "Temporário",
    "vacancy_type_freelancer": "Freelancer",
}

executando = True


# --- 2. TELEGRAM ---
def enviar_mensagem_telegram(mensagem, sem_preview=False):
    if not TELEGRAM_ATIVO:
        return False
    try:
        r = requests.post(
            f"https://api.telegram.org/bot{TOKEN}/sendMessage",
            json={"chat_id": CHAT_ID, "text": mensagem, "parse_mode": "HTML",
                  "disable_web_page_preview": sem_preview},
            timeout=10,
        )
        return r.status_code == 200
    except Exception as e:
        print(f"❌ Erro ao enviar para o Telegram: {e}")
        return False


def enviar_mensagem_manutencao():
    enviar_mensagem_telegram("⚠️ <b>MANUTENÇÃO</b>\n\nO robô de vagas está passando por manutenção no momento. Em breve retornaremos com as atualizações!")


def enviar_mensagem_retorno():
    enviar_mensagem_telegram("✅ <b>ROBÔ ATIVADO</b>\n\nManutenção concluída! O robô de vagas está funcionando normalmente novamente e continuará enviando as vagas disponíveis.")


# --- 3. INTERRUPÇÃO ---
def signal_handler(signum, frame):
    global executando
    print("\n🛑 Recebido sinal de interrupção. Encerrando o bot...")
    executando = False
    enviar_mensagem_manutencao()
    sys.exit(0)


signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)


# --- 4. SUPABASE (API REST) ---
def _headers_supabase(extra=None):
    h = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}", "Content-Type": "application/json"}
    if extra:
        h.update(extra)
    return h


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
        params={"on_conflict": "link"}, json=registros, timeout=15)
    r.raise_for_status()


def atualizar_status(vagas_novas):
    """Registra a hora da última varredura (o site mostra 'atualizado há X min')."""
    try:
        requests.patch(f"{SUPABASE_URL}/rest/v1/coletor_status", headers=_headers_supabase(
            {"Prefer": "return=minimal"}), params={"id": "eq.1"},
            json={"ultima_execucao": datetime.now(timezone.utc).isoformat(), "vagas_novas": vagas_novas},
            timeout=10)
    except Exception as e:
        print(f"⚠️ Não foi possível atualizar o status do coletor: {e}")


# --- 5. CONVERSÕES ---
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
    try:
        brt = datetime.fromisoformat(reg["publicada_em"]) - timedelta(hours=3)
        data_f, hora_f = brt.strftime("%d/%m/%Y"), brt.strftime("%H:%M")
    except Exception:
        data_f, hora_f = "Sem data", "--:--"
    local = f"{reg['cidade'] or ESTADO_BUSCA} - {reg['estado'] or ESTADO_BUSCA}"
    return (f"🎯 <b>VAGA GUPY - {NOME_FILTRO}!</b>\n\n"
            f"💼 <b>Vaga:</b> {reg['titulo']}\n"
            f"🏢 <b>Empresa:</b> {reg['empresa'] or 'Empresa não informada'}\n"
            f"📍 <b>Local:</b> {local}\n"
            f"💻 <b>Modelo:</b> {TRADUCAO_MODELO.get(reg['modelo'] or '', 'Não informado')}\n"
            f"📄 <b>Tipo:</b> {reg['tipo']}\n"
            f"♿ <b>PCD:</b> {'Sim' if reg['pcd'] else 'Não informado'}\n"
            f"📅 <b>Data:</b> {data_f} às {hora_f}\n\n"
            f"🔗 <a href='{reg['link']}'>Clique aqui para se candidatar na plataforma</a>")


# --- 6. VARREDURA DA GUPY ---
def buscar_vagas_gupy():
    print(f"🚀 Varrendo vagas para: {NOME_FILTRO}...")
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Origin': 'https://portal.gupy.io',
    }
    url_api = "https://employability-portal.gupy.io/api/v1/jobs"
    novas_ciclo = 0
    vagas_velhas = 0

    for pagina in range(1, PAGINA_MAXIMA + 1):
        if not executando:
            break
        print(f"   ⏳ Lendo página {pagina} de {PAGINA_MAXIMA}...")
        params = {'state': ESTADO_BUSCA, 'limit': POR_PAGINA, 'offset': (pagina - 1) * POR_PAGINA}
        try:
            resposta = requests.get(url_api, headers=headers, params=params, timeout=15)
            if resposta.status_code != 200:
                print(f"🛑 Erro de conexão com a Gupy. Código HTTP: {resposta.status_code}")
                break
            try:
                lista = resposta.json().get('data', [])
            except Exception:
                print("🛑 Fomos bloqueados! O servidor não enviou os dados JSON.")
                break
            if not lista:
                print("   🔚 Não há mais vagas disponíveis nesta busca.")
                break

            registros = [montar_registro(v) for v in lista if v.get('jobUrl')]
            existentes = links_ja_salvos([r["link"] for r in registros])

            novos = []
            for reg in registros:
                if reg["link"] in existentes:
                    vagas_velhas += 1
                    if vagas_velhas >= LIMITE_VELHAS:
                        break
                else:
                    vagas_velhas = 0
                    novos.append(reg)

            salvar_vagas(novos)
            novas_ciclo += len(novos)

            for reg in novos:
                if not executando:
                    break
                if enviar_mensagem_telegram(mensagem_telegram(reg), sem_preview=True):
                    print(f"✅ Enviada: {reg['titulo'][:40]}...")
                    time.sleep(2)

            if vagas_velhas >= LIMITE_VELHAS:
                print(f"   🛑 {LIMITE_VELHAS} vagas seguidas já conhecidas. Fim da varredura.")
                break
        except requests.HTTPError as e:
            print(f"⚠️ Erro no Supabase: {e} — {getattr(e.response, 'text', '')[:200]}")
            break
        except Exception as e:
            print(f"⚠️ Erro de execução: {e}")
            break

    atualizar_status(novas_ciclo)
    print(f"\n✅ Varredura finalizada! {novas_ciclo} novas vagas salvas.")
    return novas_ciclo


# --- 7. LOOP PRINCIPAL ---
def main():
    if not SUPABASE_URL or not SUPABASE_KEY:
        print("❌ ERRO: SUPABASE_URL ou SUPABASE_SECRET_KEY não encontrados no arquivo .env!")
        return

    print("🤖 Bot de vagas Gupy iniciado!")
    print(f"📌 Monitorando vagas para: {ESTADO_BUSCA}")
    print(f"⏰ Verificando novas vagas a cada {INTERVALO_MINUTOS} minuto(s)")
    print(f"💬 Telegram: {'ativado' if TELEGRAM_ATIVO else 'desativado (só alimenta o site)'}")
    print("🔴 Para parar o bot, pressione Ctrl+C\n")

    enviar_mensagem_retorno()
    ciclo = 0
    while executando:
        ciclo += 1
        print(f"\n{'=' * 50}\n🔄 CICLO #{ciclo} - {datetime.now().strftime('%d/%m/%Y %H:%M:%S')}\n{'=' * 50}")
        try:
            if buscar_vagas_gupy() == 0:
                print("📭 Nenhuma vaga nova encontrada neste ciclo.")
            print(f"\n⏳ Aguardando {INTERVALO_MINUTOS} minuto(s) até a próxima verificação...")
            for _ in range(INTERVALO_MINUTOS * 60):
                if not executando:
                    break
                time.sleep(1)
        except Exception as e:
            print(f"❌ Erro crítico no ciclo #{ciclo}: {e}")
            time.sleep(60)


if __name__ == '__main__':
    main()
