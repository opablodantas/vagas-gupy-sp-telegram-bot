"""Respostas falsas da Gupy e do Telegram, para testar sem acessar a internet."""

import json


class Resposta:
    def __init__(self, status_code=200, dados=None, texto=None):
        self.status_code = status_code
        self._dados = dados
        self.text = texto if texto is not None else json.dumps(dados)
        self.headers = {}

    def json(self):
        if self._dados is None:
            raise ValueError("sem json")
        return self._dados


def vaga(i, nome=None):
    return {
        "id": i,
        "name": nome or f"Analista {i}",
        "careerPageName": "Empresa",
        "type": "vacancy_type_effective",
        "publishedDate": "2026-12-12T03:10:03.570Z",
        "workplaceType": "hybrid",
        "city": "São Paulo",
        "state": "São Paulo",
        "jobUrl": f"https://empresa.gupy.io/job/{i}",
        "disabilities": True,
    }


class SessaoFalsa:
    """Simula requests: a Gupy devolve `vagas` na 1ª página; o Telegram responde em sequência."""

    def __init__(self, vagas, respostas_telegram=None):
        self.vagas = vagas
        self.respostas_telegram = list(respostas_telegram or [])
        self.mensagens = []
        self.consultas = []

    def get(self, url, headers=None, params=None, timeout=None):
        self.consultas.append((url, params))
        inicio = params["offset"]
        return Resposta(200, {"data": self.vagas[inicio : inicio + params["limit"]]})

    def post(self, url, json=None, timeout=None):
        self.mensagens.append(json["text"])
        return self.respostas_telegram.pop(0) if self.respostas_telegram else Resposta(200, {"ok": True})
