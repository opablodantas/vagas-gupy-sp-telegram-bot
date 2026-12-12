"""Bot de vagas da Gupy para o Telegram.

Modos de uso:
    python app.py             roda sem parar, buscando vagas a cada 5 minutos (uso no computador)
    python app.py --uma-vez   faz uma busca e termina (uso no GitHub Actions)
"""

import argparse
import logging
import os
import signal
import sys
import time
from dataclasses import dataclass

import requests
from dotenv import load_dotenv

import envio_telegram
import gupy
from armazenamento import criar_armazenamento

DIRETORIO_ATUAL = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(DIRETORIO_ATUAL, ".env"))

NOME_DO_BOT = "vagas-gupy-sp"
CAMINHO_SQLITE = os.path.join(DIRETORIO_ATUAL, "vagas_gupy.db")


@dataclass(frozen=True)
class Regiao:
    nome: str  # nome exibido na mensagem
    estado: str  # valor do filtro "state" da Gupy
    variavel_chat: str  # variável de ambiente com o ID do grupo do Telegram


REGIOES = [
    Regiao(nome="SÃO PAULO", estado="São Paulo", variavel_chat="CHAT_ID_GRUPO"),
]

PAGINA_MAXIMA = 35
TAMANHO_PAGINA = 10
LIMITE_VELHAS = 20  # vagas seguidas já enviadas: daí para trás está tudo enviado
PAGINAS_SEMENTE = 3  # na primeira execução, só registra as vagas atuais, sem enviar
INTERVALO_MINUTOS = 5

log = logging.getLogger(NOME_DO_BOT)
executando = True


def varrer_regiao(regiao: Regiao, armazenamento, token: str, chat_id: str, sessao=requests) -> int:
    """Envia as vagas novas da região. Retorna quantas foram enviadas."""
    if armazenamento.total(regiao.nome) == 0:
        return semear(regiao, armazenamento, sessao)

    enviadas = 0
    velhas_seguidas = 0
    for pagina in range(PAGINA_MAXIMA):
        vagas = gupy.buscar_pagina(regiao.estado, pagina * TAMANHO_PAGINA, TAMANHO_PAGINA, sessao=sessao)
        if not vagas:
            break

        for vaga in vagas:
            if not executando:
                return enviadas
            link = vaga.get("jobUrl")
            if not link:
                continue

            if armazenamento.ja_enviada(link):
                velhas_seguidas += 1
                if velhas_seguidas >= LIMITE_VELHAS:
                    return enviadas
                continue

            velhas_seguidas = 0
            mensagem = gupy.formatar_mensagem(vaga, regiao.nome)
            if envio_telegram.enviar(token, chat_id, mensagem, sessao=sessao):
                # Só marca como enviada depois que o Telegram confirmou
                armazenamento.registrar(link, regiao.nome, vaga.get("name", ""), vaga.get("publishedDate", ""))
                enviadas += 1
                log.info("Enviada (%s): %s", regiao.nome, (vaga.get("name") or "")[:60])
            time.sleep(envio_telegram.INTERVALO_ENTRE_MENSAGENS)
    return enviadas


def semear(regiao: Regiao, armazenamento, sessao=requests) -> int:
    """Primeira execução com a memória vazia: registra as vagas atuais sem enviar.

    Evita despejar centenas de vagas antigas no grupo de uma vez.
    """
    registradas = 0
    for pagina in range(PAGINAS_SEMENTE):
        for vaga in gupy.buscar_pagina(regiao.estado, pagina * TAMANHO_PAGINA, TAMANHO_PAGINA, sessao=sessao):
            if vaga.get("jobUrl"):
                armazenamento.registrar(vaga["jobUrl"], regiao.nome, vaga.get("name", ""), vaga.get("publishedDate", ""))
                registradas += 1
    log.info(
        "%s: memória vazia, %d vagas atuais registradas sem envio. Próximas buscas enviam só as novas.", regiao.nome, registradas
    )
    return 0


def executar_ciclo(token: str, armazenamento) -> tuple[int, int]:
    """Varre todas as regiões. Retorna (vagas enviadas, regiões com erro)."""
    total, erros = 0, 0
    for regiao in REGIOES:
        chat_id = os.getenv(regiao.variavel_chat)
        if not chat_id:
            log.warning("%s não configurado: pulando %s.", regiao.variavel_chat, regiao.nome)
            continue
        try:
            total += varrer_regiao(regiao, armazenamento, token, chat_id)
        except gupy.ErroGupy as exc:
            erros += 1
            log.error("Gupy falhou para %s: %s", regiao.nome, exc)
        except requests.RequestException as exc:
            erros += 1
            log.error("Erro de rede em %s: %s", regiao.nome, exc)
    armazenamento.limpar_antigas()
    return total, erros


def avisar_grupos(token: str, texto: str) -> None:
    for regiao in REGIOES:
        chat_id = os.getenv(regiao.variavel_chat)
        if chat_id:
            envio_telegram.enviar(token, chat_id, texto, tentativas=1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Bot de vagas da Gupy para o Telegram")
    parser.add_argument("--uma-vez", action="store_true", help="faz uma busca e termina (GitHub Actions)")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    token = os.getenv("TELEGRAM_TOKEN")
    if not token:
        log.error("TELEGRAM_TOKEN não encontrado (arquivo .env ou segredo do GitHub).")
        return 1
    if not any(os.getenv(r.variavel_chat) for r in REGIOES):
        log.error("Nenhum ID de grupo configurado (%s).", ", ".join(r.variavel_chat for r in REGIOES))
        return 1

    armazenamento = criar_armazenamento(NOME_DO_BOT, CAMINHO_SQLITE)
    log.info("Memória de vagas: %s", type(armazenamento).__name__)

    if args.uma_vez:
        try:
            enviadas, erros = executar_ciclo(token, armazenamento)
        finally:
            armazenamento.fechar()
        log.info("Busca concluída: %d vagas novas enviadas.", enviadas)
        # Código de saída diferente de zero faz o GitHub avisar por e-mail que a busca falhou
        return 1 if erros == len(REGIOES) else 0

    def encerrar(signum, frame):
        global executando
        executando = False
        log.info("Encerrando o bot...")
        avisar_grupos(token, "⚠️ <b>MANUTENÇÃO</b>\n\nO robô de vagas está em manutenção. Em breve voltamos com as atualizações!")
        armazenamento.fechar()
        sys.exit(0)

    signal.signal(signal.SIGINT, encerrar)
    signal.signal(signal.SIGTERM, encerrar)

    avisar_grupos(token, "✅ <b>ROBÔ ATIVADO</b>\n\nO robô de vagas está funcionando e vai enviar as vagas novas por aqui.")
    while executando:
        enviadas, _ = executar_ciclo(token, armazenamento)
        log.info("Ciclo concluído: %d vagas novas. Próxima busca em %d minutos.", enviadas, INTERVALO_MINUTOS)
        for _ in range(INTERVALO_MINUTOS * 60):
            if not executando:
                break
            time.sleep(1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
