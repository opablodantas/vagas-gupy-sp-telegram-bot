import pytest

import app
import envio_telegram
from armazenamento import ArmazenamentoSQLite
from tests.fakes import Resposta, SessaoFalsa, vaga


@pytest.fixture(autouse=True)
def sem_espera(monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)


@pytest.fixture
def memoria(tmp_path):
    return ArmazenamentoSQLite(str(tmp_path / "teste.db"))


REGIAO = app.REGIOES[0]


def test_primeira_execucao_registra_sem_enviar(memoria):
    sessao = SessaoFalsa([vaga(i) for i in range(5)])
    assert app.varrer_regiao(REGIAO, memoria, "token", "chat", sessao=sessao) == 0
    assert sessao.mensagens == []
    assert memoria.total(REGIAO.nome) == 5


def test_envia_so_as_vagas_novas(memoria):
    memoria.registrar(vaga(0)["jobUrl"], REGIAO.nome, "", "")
    sessao = SessaoFalsa([vaga(2), vaga(1), vaga(0)])
    assert app.varrer_regiao(REGIAO, memoria, "token", "chat", sessao=sessao) == 2
    assert len(sessao.mensagens) == 2


def test_vaga_que_falhou_no_telegram_nao_e_marcada_como_enviada(memoria):
    memoria.registrar("https://antiga", REGIAO.nome, "", "")
    sessao = SessaoFalsa([vaga(1), vaga(2)], respostas_telegram=[Resposta(400, {"description": "erro"})])
    assert app.varrer_regiao(REGIAO, memoria, "token", "chat", sessao=sessao) == 1
    assert not memoria.ja_enviada(vaga(1)["jobUrl"])  # volta na próxima busca
    assert memoria.ja_enviada(vaga(2)["jobUrl"])


def test_respeita_limite_do_telegram(memoria):
    memoria.registrar("https://antiga", REGIAO.nome, "", "")
    sessao = SessaoFalsa([vaga(1)], respostas_telegram=[Resposta(429, {"parameters": {"retry_after": 1}})])
    assert app.varrer_regiao(REGIAO, memoria, "token", "chat", sessao=sessao) == 1
    assert len(sessao.mensagens) == 2  # tentou de novo depois de esperar


def test_para_ao_encontrar_muitas_vagas_ja_enviadas(memoria):
    vagas = [vaga(i) for i in range(100)]
    for v in vagas:
        memoria.registrar(v["jobUrl"], REGIAO.nome, "", "")
    sessao = SessaoFalsa(vagas)
    assert app.varrer_regiao(REGIAO, memoria, "token", "chat", sessao=sessao) == 0
    assert len(sessao.consultas) == app.LIMITE_VELHAS // app.TAMANHO_PAGINA


def test_banco_antigo_sem_coluna_regiao_continua_valendo(tmp_path):
    import sqlite3

    caminho = str(tmp_path / "antigo.db")
    conn = sqlite3.connect(caminho)
    conn.execute("CREATE TABLE vagas_enviadas (link TEXT PRIMARY KEY, data_publicacao TEXT, titulo TEXT)")
    conn.execute("INSERT INTO vagas_enviadas VALUES ('https://x', '01/01/2026', 'Vaga')")
    conn.commit()
    conn.close()
    memoria = ArmazenamentoSQLite(caminho)
    assert memoria.ja_enviada("https://x")
    assert memoria.total(REGIAO.nome) == 1  # não volta para o modo de primeira execução


def test_intervalo_respeita_limite_de_20_mensagens_por_minuto():
    assert 60 / envio_telegram.INTERVALO_ENTRE_MENSAGENS <= 20
