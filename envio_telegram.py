"""Envio de mensagens para o Telegram, respeitando o limite de envio da API."""

import logging
import time

import requests

log = logging.getLogger(__name__)

# O Telegram aceita cerca de 20 mensagens por minuto no mesmo grupo.
INTERVALO_ENTRE_MENSAGENS = 3.5


def enviar(token: str, chat_id: str, texto: str, tentativas: int = 3, sessao=requests) -> bool:
    """Envia a mensagem. Retorna True só quando o Telegram confirma o envio."""
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": texto,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    for _ in range(tentativas):
        try:
            resposta = sessao.post(url, json=payload, timeout=10)
        except requests.RequestException as exc:
            log.warning("Falha de rede ao enviar para o Telegram: %s", exc)
            time.sleep(5)
            continue

        if resposta.status_code == 200:
            return True
        if resposta.status_code == 429:
            try:
                espera = resposta.json().get("parameters", {}).get("retry_after", 30)
            except ValueError:
                espera = 30
            log.info("Limite do Telegram atingido. Aguardando %ss.", espera)
            time.sleep(espera + 1)
            continue

        # 400/403 etc.: repetir não resolve (mensagem inválida, bot fora do grupo...)
        log.error("Telegram recusou a mensagem (HTTP %s): %s", resposta.status_code, resposta.text[:200])
        return False
    return False
