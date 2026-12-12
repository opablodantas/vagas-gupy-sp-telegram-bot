from armazenamento import ArmazenamentoSQLite, ArmazenamentoSupabase, criar_armazenamento
from tests.fakes import Resposta


class SessaoSupabase:
    def __init__(self, resposta):
        self.resposta = resposta
        self.chamadas = []

    def _registrar(self, metodo, url, **kwargs):
        self.chamadas.append((metodo, url, kwargs))
        return self.resposta

    def get(self, url, **kwargs):
        return self._registrar("GET", url, **kwargs)

    def post(self, url, **kwargs):
        return self._registrar("POST", url, **kwargs)


def test_escolhe_supabase_quando_configurado(monkeypatch, tmp_path):
    monkeypatch.setenv("SUPABASE_URL", "https://abc.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_teste")
    assert isinstance(criar_armazenamento("bot", str(tmp_path / "x.db")), ArmazenamentoSupabase)


def test_usa_sqlite_sem_supabase(monkeypatch, tmp_path):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SECRET_KEY", raising=False)
    assert isinstance(criar_armazenamento("bot", str(tmp_path / "x.db")), ArmazenamentoSQLite)


def test_supabase_filtra_pelo_bot_e_ignora_duplicadas():
    sessao = SessaoSupabase(Resposta(201, []))
    memoria = ArmazenamentoSupabase("https://abc.supabase.co/", "sb_secret_teste", "vagas-gupy-sp", sessao=sessao)
    memoria.registrar("https://vaga", "SÃO PAULO", "Analista", "2026-12-12T03:10:03.570Z")
    metodo, url, kwargs = sessao.chamadas[0]
    assert url == "https://abc.supabase.co/rest/v1/vagas_enviadas"
    assert kwargs["json"]["bot"] == "vagas-gupy-sp"
    assert "ignore-duplicates" in kwargs["headers"]["Prefer"]
    assert "Authorization" not in kwargs["headers"]  # chave nova vai só no cabeçalho apikey


def test_supabase_consulta_vaga_enviada():
    sessao = SessaoSupabase(Resposta(200, [{"link": "https://vaga"}]))
    memoria = ArmazenamentoSupabase("https://abc.supabase.co", "eyJchave_antiga", "vagas-gupy-sp", sessao=sessao)
    assert memoria.ja_enviada("https://vaga")
    _, _, kwargs = sessao.chamadas[0]
    assert kwargs["params"]["bot"] == "eq.vagas-gupy-sp"
    assert kwargs["headers"]["Authorization"] == "Bearer eyJchave_antiga"
