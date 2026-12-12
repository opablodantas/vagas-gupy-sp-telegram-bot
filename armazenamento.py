"""Memória das vagas já enviadas: SQLite no computador ou Supabase na nuvem.

Com SUPABASE_URL e SUPABASE_SECRET_KEY configurados, o bot usa o Supabase
(necessário no GitHub Actions, onde cada execução começa do zero).
Sem eles, usa o arquivo local vagas_gupy.db, como antes.
"""

import os
import sqlite3
from datetime import UTC, datetime, timedelta

import requests

DIAS_DE_RETENCAO = 60


class ArmazenamentoSQLite:
    def __init__(self, caminho: str):
        self.conn = sqlite3.connect(caminho)
        self.conn.execute(
            """CREATE TABLE IF NOT EXISTS vagas_enviadas (
                   link TEXT PRIMARY KEY,
                   data_publicacao TEXT,
                   titulo TEXT
               )"""
        )
        colunas = {linha[1] for linha in self.conn.execute("PRAGMA table_info(vagas_enviadas)")}
        if "regiao" not in colunas:
            self.conn.execute("ALTER TABLE vagas_enviadas ADD COLUMN regiao TEXT")
        self.conn.commit()

    def ja_enviada(self, link: str) -> bool:
        return self.conn.execute("SELECT 1 FROM vagas_enviadas WHERE link = ?", (link,)).fetchone() is not None

    def total(self, regiao: str) -> int:
        # Registros antigos (de antes desta versão) não têm região: contam para todas.
        return self.conn.execute("SELECT COUNT(*) FROM vagas_enviadas WHERE regiao = ? OR regiao IS NULL", (regiao,)).fetchone()[
            0
        ]

    def registrar(self, link: str, regiao: str, titulo: str, publicada_em: str) -> None:
        self.conn.execute(
            "INSERT OR IGNORE INTO vagas_enviadas (link, data_publicacao, titulo, regiao) VALUES (?, ?, ?, ?)",
            (link, publicada_em, titulo, regiao),
        )
        self.conn.commit()

    def limpar_antigas(self) -> None:
        """Mantém o arquivo pequeno: guarda só as 8.000 vagas mais recentes."""
        self.conn.execute(
            """DELETE FROM vagas_enviadas WHERE rowid NOT IN (
                   SELECT rowid FROM vagas_enviadas ORDER BY rowid DESC LIMIT 8000
               )"""
        )
        self.conn.commit()

    def fechar(self) -> None:
        self.conn.close()


class ArmazenamentoSupabase:
    """Usa a API REST do Supabase (PostgREST) com a chave secreta do projeto."""

    def __init__(self, url: str, chave: str, bot: str, sessao=requests):
        self.base = url.rstrip("/") + "/rest/v1/vagas_enviadas"
        self.bot = bot
        self.sessao = sessao
        self.headers = {"apikey": chave, "Content-Type": "application/json"}
        if chave.startswith("eyJ"):  # chave service_role antiga (JWT)
            self.headers["Authorization"] = f"Bearer {chave}"

    def _verificar(self, resposta) -> None:
        if resposta.status_code >= 300:
            raise RuntimeError(f"Supabase respondeu HTTP {resposta.status_code}: {resposta.text[:200]}")

    def ja_enviada(self, link: str) -> bool:
        r = self.sessao.get(
            self.base,
            headers=self.headers,
            params={"select": "link", "bot": f"eq.{self.bot}", "link": f"eq.{link}", "limit": 1},
            timeout=10,
        )
        self._verificar(r)
        return len(r.json()) > 0

    def total(self, regiao: str) -> int:
        r = self.sessao.get(
            self.base,
            headers={**self.headers, "Prefer": "count=exact", "Range": "0-0"},
            params={"select": "link", "bot": f"eq.{self.bot}", "regiao": f"eq.{regiao}"},
            timeout=10,
        )
        self._verificar(r)
        intervalo = r.headers.get("Content-Range", "*/0")
        return int(intervalo.split("/")[-1] or 0)

    def registrar(self, link: str, regiao: str, titulo: str, publicada_em: str) -> None:
        r = self.sessao.post(
            self.base,
            headers={**self.headers, "Prefer": "resolution=ignore-duplicates,return=minimal"},
            json={
                "bot": self.bot,
                "link": link,
                "regiao": regiao,
                "titulo": titulo,
                "publicada_em": publicada_em or None,
            },
            timeout=10,
        )
        self._verificar(r)

    def limpar_antigas(self) -> None:
        limite = (datetime.now(UTC) - timedelta(days=DIAS_DE_RETENCAO)).isoformat()
        r = self.sessao.delete(
            self.base,
            headers=self.headers,
            params={"bot": f"eq.{self.bot}", "enviada_em": f"lt.{limite}"},
            timeout=15,
        )
        self._verificar(r)

    def fechar(self) -> None:
        pass


def criar_armazenamento(bot: str, caminho_sqlite: str):
    url = os.getenv("SUPABASE_URL")
    chave = os.getenv("SUPABASE_SECRET_KEY")
    if url and chave:
        return ArmazenamentoSupabase(url, chave, bot)
    return ArmazenamentoSQLite(caminho_sqlite)
