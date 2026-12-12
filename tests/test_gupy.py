import pytest

import gupy
from tests.fakes import Resposta, SessaoFalsa, vaga


def test_usa_a_api_nova_com_filtro_de_estado():
    sessao = SessaoFalsa([vaga(1)])
    gupy.buscar_pagina("São Paulo", 0, 10, sessao=sessao)
    url, params = sessao.consultas[0]
    assert url == "https://portal.gupy.io/api/job-search/jobs"
    assert params == {"state": "São Paulo", "limit": 10, "offset": 0}


@pytest.mark.parametrize(
    "resposta",
    [Resposta(404, {"erro": 1}), Resposta(200, None, texto="<html>"), Resposta(200, {"outra": []})],
)
def test_erro_claro_quando_a_api_muda_ou_bloqueia(resposta):
    class Sessao:
        def get(self, *a, **k):
            return resposta

    with pytest.raises(gupy.ErroGupy):
        gupy.buscar_pagina("São Paulo", 0, sessao=Sessao())


def test_mensagem_escapa_caracteres_html():
    texto = gupy.formatar_mensagem(vaga(1, nome="Analista <Dados> & BI"), "SÃO PAULO")
    assert "Analista &lt;Dados&gt; &amp; BI" in texto
    assert "<Dados>" not in texto


def test_converte_horario_para_brasilia():
    assert gupy.converter_data("2026-12-12T03:10:03.570Z") == ("12/12/2026", "00:10")
    assert gupy.converter_data("") == ("Sem data", "--:--")


def test_traduz_modelo_e_tipo():
    texto = gupy.formatar_mensagem(vaga(1), "SÃO PAULO")
    assert "Híbrido" in texto and "Efetivo" in texto
