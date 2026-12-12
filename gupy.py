"""Busca de vagas no portal da Gupy e formatação das mensagens."""

import html
from datetime import datetime, timedelta

import requests

# Em dez/2026 a Gupy desativou o endpoint antigo (employability-portal.gupy.io/api/v1/jobs).
# O portal passou a usar este, com os mesmos campos e as vagas mais recentes primeiro.
URL_API = "https://portal.gupy.io/api/job-search/jobs"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Referer": "https://portal.gupy.io/job-search/term=",
    "Origin": "https://portal.gupy.io",
}

TRADUCAO_MODELO = {
    "on-site": "Presencial",
    "hybrid": "Híbrido",
    "remote": "Remoto",
}

TRADUCAO_TIPO_VAGA = {
    "vacancy_type_effective": "Efetivo",
    "vacancy_type_apprentice": "Jovem Aprendiz",
    "vacancy_type_internship": "Estágio",
    "vacancy_type_temporary": "Temporário",
    "vacancy_type_freelancer": "Freelancer",
}


class ErroGupy(Exception):
    """A API da Gupy não respondeu como esperado (mudou, caiu ou bloqueou)."""


def buscar_pagina(estado: str, offset: int, limite: int = 10, sessao=requests) -> list[dict]:
    """Retorna uma página de vagas do estado, das mais recentes para as mais antigas."""
    params = {"state": estado, "limit": limite, "offset": offset}
    resposta = sessao.get(URL_API, headers=HEADERS, params=params, timeout=15)
    if resposta.status_code != 200:
        raise ErroGupy(f"HTTP {resposta.status_code} ao consultar a Gupy")
    try:
        dados = resposta.json()
    except ValueError as exc:
        raise ErroGupy("A Gupy não devolveu JSON (possível bloqueio ou mudança de API)") from exc
    if "data" not in dados:
        raise ErroGupy("Resposta da Gupy sem o campo 'data' (a API pode ter mudado)")
    return dados["data"] or []


def converter_data(data_iso: str) -> tuple[str, str]:
    """Converte a data UTC da Gupy para (dd/mm/aaaa, hh:mm) no horário de Brasília."""
    try:
        data_utc = datetime.strptime(data_iso.split(".")[0], "%Y-%m-%dT%H:%M:%S")
    except (AttributeError, ValueError):
        return "Sem data", "--:--"
    data_brt = data_utc - timedelta(hours=3)
    return data_brt.strftime("%d/%m/%Y"), data_brt.strftime("%H:%M")


def formatar_mensagem(vaga: dict, nome_regiao: str) -> str:
    """Monta a mensagem HTML do Telegram. Todo texto vindo da Gupy é escapado."""
    titulo = html.escape(vaga.get("name") or "Título indisponível")
    empresa = html.escape(vaga.get("careerPageName") or "Empresa não informada")
    cidade = vaga.get("city") or ""
    estado = vaga.get("state") or ""
    local = html.escape(f"{cidade} - {estado}" if cidade and estado else estado or "Local não informado")
    modelo = TRADUCAO_MODELO.get(vaga.get("workplaceType", ""), "Não informado")
    tipo = TRADUCAO_TIPO_VAGA.get(vaga.get("type", ""), "Outros")
    pcd = "Sim" if vaga.get("disabilities") else "Não informado"
    data_f, hora_f = converter_data(vaga.get("publishedDate", ""))
    link = html.escape(vaga.get("jobUrl", ""), quote=True)

    return (
        f"🎯 <b>VAGA GUPY - {html.escape(nome_regiao)}!</b>\n\n"
        f"💼 <b>Vaga:</b> {titulo}\n"
        f"🏢 <b>Empresa:</b> {empresa}\n"
        f"📍 <b>Local:</b> {local}\n"
        f"💻 <b>Modelo:</b> {modelo}\n"
        f"📄 <b>Tipo:</b> {tipo}\n"
        f"♿ <b>PCD:</b> {pcd}\n"
        f"📅 <b>Data:</b> {data_f} às {hora_f}\n\n"
        f'🔗 <a href="{link}">Clique aqui para se candidatar na plataforma</a>'
    )
