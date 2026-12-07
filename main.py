from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from typing import Any


def garantir_dependencias(pacotes: dict[str, str]) -> None:
    """Instala automaticamente no ambiente Python atual (.venv ou global) pacotes ausentes."""
    faltando = [pip_pkg for mod, pip_pkg in pacotes.items() if importlib.util.find_spec(mod) is None]
    if faltando:
        print(f"Instalando dependências ausentes no ambiente Python ({', '.join(faltando)})...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", *faltando])


garantir_dependencias(
    {
        "pandas": "pandas",
        "openpyxl": "openpyxl",
        "sqlalchemy": "sqlalchemy",
    }
)

import pandas as pd
from sqlalchemy import create_engine, text

from criar_banco import popular_banco_teste

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "dados_teste.db"
DEFAULT_OUTPUT_PATH = BASE_DIR / "saida" / "vendas.xlsx"

INVALID_SHEET_CHARS = re.compile(r"[:\\/?*\[\]]")


def sanitizar_nome_aba(nome_bruto: str, abas_usadas: set[str]) -> str:
    """Normaliza o título da aba respeitando o limite de 31 caracteres e unicidade do Excel."""
    limpo = INVALID_SHEET_CHARS.sub("_", nome_bruto).strip().strip("'")
    base = (limpo or "consulta")[:31]
    candidato = base
    contador = 2

    while candidato.lower() in abas_usadas:
        sufixo = f"_{contador}"
        candidato = f"{base[: 31 - len(sufixo)]}{sufixo}"
        contador += 1

    abas_usadas.add(candidato.lower())
    return candidato


def criar_engine_somente_leitura(caminho_banco: Path | str = DEFAULT_DB_PATH):
    """Cria engine SQLAlchemy conectando no SQLite em modo somente-leitura para proteger o banco."""
    db_path = Path(caminho_banco).resolve()
    if not db_path.exists():
        popular_banco_teste(db_path)

    uri = f"file:{db_path.as_posix()}?mode=ro"
    return create_engine(
        "sqlite://",
        creator=lambda: sqlite3.connect(uri, uri=True),
    )


def ajustar_largura_colunas(worksheet, df: pd.DataFrame) -> None:
    """Ajusta a largura das colunas no Excel para facilitar a leitura imediata."""
    for idx, coluna in enumerate(df.columns, start=1):
        letra = worksheet.cell(row=1, column=idx).column_letter
        amostra = df[coluna].astype(str).head(100).tolist() if not df.empty else []
        maior = max([len(str(coluna)), *(len(valor) for valor in amostra)], default=10)
        worksheet.column_dimensions[letra].width = min(max(maior + 4, 12), 45)


def executar_lote_sql_para_excel(
    entradas_sql: list[tuple[str, str]],
    arquivo_saida: Path | str = DEFAULT_OUTPUT_PATH,
    caminho_banco: Path | str = DEFAULT_DB_PATH,
    limite_previa: int = 200,
) -> dict[str, Any]:
    """
    Executa uma lista de tuplas (nome_arquivo, consulta_sql), grava um .xlsx multiabas
    e retorna os metadados e prévias para a API/Frontend.
    """
    caminho_saida = Path(arquivo_saida)
    if not caminho_saida.is_absolute():
        caminho_saida = (BASE_DIR / caminho_saida).resolve()

    engine = criar_engine_somente_leitura(caminho_banco)
    abas_usadas: set[str] = set()
    resultados_abas: list[dict[str, Any]] = []
    dataframes_validos: list[tuple[str, pd.DataFrame]] = []

    try:
        with engine.connect() as conexao:
            for nome_origem, consulta_sql in entradas_sql:
                stem = Path(nome_origem).stem
                nome_aba = sanitizar_nome_aba(stem, abas_usadas)
                sql_limpo = consulta_sql.strip()

                if not sql_limpo:
                    resultados_abas.append(
                        {
                            "aba": nome_aba,
                            "arquivo_origem": Path(nome_origem).name,
                            "linhas": 0,
                            "colunas": [],
                            "previa": [],
                            "previa_truncada": False,
                            "sql": consulta_sql,
                            "status": "erro",
                            "erro": "O arquivo SQL está vazio.",
                        }
                    )
                    continue

                try:
                    df = pd.read_sql_query(text(sql_limpo), conexao)
                    dataframes_validos.append((nome_aba, df))
                    previa_registros = json.loads(
                        df.head(limite_previa).to_json(orient="records", date_format="iso")
                    )
                    resultados_abas.append(
                        {
                            "aba": nome_aba,
                            "arquivo_origem": Path(nome_origem).name,
                            "linhas": int(len(df)),
                            "colunas": [str(col) for col in df.columns],
                            "previa": previa_registros,
                            "previa_truncada": len(df) > limite_previa,
                            "sql": sql_limpo,
                            "status": "ok",
                            "erro": None,
                        }
                    )
                    print(f"Aba '{nome_aba}' gerada com {len(df)} linhas.")
                except Exception as exc:
                    resultados_abas.append(
                        {
                            "aba": nome_aba,
                            "arquivo_origem": Path(nome_origem).name,
                            "linhas": 0,
                            "colunas": [],
                            "previa": [],
                            "previa_truncada": False,
                            "sql": sql_limpo,
                            "status": "erro",
                            "erro": str(exc),
                        }
                    )
    finally:
        engine.dispose()

    arquivo_relativo: str | None = None
    if dataframes_validos:
        caminho_saida.parent.mkdir(parents=True, exist_ok=True)
        with pd.ExcelWriter(caminho_saida, engine="openpyxl") as writer:
            for nome_aba, df in dataframes_validos:
                df.to_excel(writer, sheet_name=nome_aba, index=False)
                ajustar_largura_colunas(writer.sheets[nome_aba], df)

        try:
            arquivo_relativo = caminho_saida.relative_to(BASE_DIR).as_posix()
        except ValueError:
            arquivo_relativo = caminho_saida.name
        print(f"Pronto! Planilha criada em {arquivo_relativo}")

    total_abas_ok = len(dataframes_validos)
    total_linhas = sum(item["linhas"] for item in resultados_abas if item["status"] == "ok")

    return {
        "arquivo_gerado": arquivo_relativo,
        "nome_arquivo": caminho_saida.name if dataframes_validos else None,
        "total_arquivos": len(entradas_sql),
        "total_abas_ok": total_abas_ok,
        "total_erros": len(entradas_sql) - total_abas_ok,
        "total_linhas": total_linhas,
        "abas": resultados_abas,
    }


def rodar_sql_para_excel(
    arquivos_sql: list[str],
    arquivo_saida: str = "saida/vendas.xlsx",
) -> dict[str, Any]:
    """ Mantém a assinatura original do motor lendo arquivos .sql do disco. """
    entradas: list[tuple[str, str]] = []
    for caminho_str in arquivos_sql:
        caminho = Path(caminho_str)
        if not caminho.is_absolute():
            caminho = BASE_DIR / caminho
        with open(caminho, "r", encoding="utf-8") as arquivo:
            entradas.append((caminho.name, arquivo.read()))

    return executar_lote_sql_para_excel(entradas, arquivo_saida=arquivo_saida)


if __name__ == "__main__":
    lista_arquivos = [
        "queries/resumo_vendas.sql",
        "queries/vendas_altas.sql",
    ]
    rodar_sql_para_excel(lista_arquivos, "saida/vendas.xlsx")
