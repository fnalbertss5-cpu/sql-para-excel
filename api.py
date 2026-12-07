from __future__ import annotations

import os
from pathlib import Path
import re
import socket
import sqlite3
import threading
import time
from typing import Annotated
import urllib.request
import webbrowser

from criar_banco import popular_banco_teste
from main import BASE_DIR, DEFAULT_DB_PATH, executar_lote_sql_para_excel, garantir_dependencias

garantir_dependencias(
    {
        "fastapi": "fastapi",
        "uvicorn": "uvicorn",
        "multipart": "python-multipart",
    }
)

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

QUERIES_DIR = BASE_DIR / "queries"
SAIDA_DIR = BASE_DIR / "saida"
FRONTEND_DIR = BASE_DIR / "frontend"

SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")

app = FastAPI(
    title="SQL para Excel — Motor & Interface Web",
    description="Executa múltiplos scripts .sql em lote, exibe prévia por aba e exporta planilha .xlsx.",
    version="1.1.0",
)

FRONTEND_DIR.mkdir(parents=True, exist_ok=True)
SAIDA_DIR.mkdir(parents=True, exist_ok=True)
QUERIES_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

# Permite abrir o frontend por outro servidor (ex.: Live Server na porta 5500 ou arquivo local)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def normalizar_nome_xlsx(nome_bruto: str) -> str:
    limpo = SAFE_FILENAME_RE.sub("_", Path(nome_bruto.strip() or "vendas.xlsx").name)
    stem = Path(limpo).stem or "vendas"
    return f"{stem[:60]}.xlsx"


def decodificar_bytes_sql(conteudo: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return conteudo.decode(encoding)
        except UnicodeDecodeError:
            continue
    return conteudo.decode("utf-8", errors="replace")


def inspecionar_banco(db_path: Path = DEFAULT_DB_PATH) -> dict:
    if not db_path.exists():
        popular_banco_teste(db_path)

    tabelas = []
    conexao = sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)
    try:
        cursor = conexao.cursor()
        nomes_tabelas = [
            row[0]
            for row in cursor.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
            ).fetchall()
        ]
        for nome in nomes_tabelas:
            ident = '"' + nome.replace('"', '""') + '"'
            qtd = cursor.execute(f"SELECT COUNT(*) FROM {ident}").fetchone()[0]
            colunas = [col[1] for col in cursor.execute(f"PRAGMA table_info({ident})").fetchall()]
            tabelas.append({"nome": nome, "linhas": qtd, "colunas": colunas})
    finally:
        conexao.close()

    return {
        "arquivo": db_path.name,
        "tabelas": tabelas,
    }


def listar_queries_locais() -> list[dict]:
    itens = []
    for arquivo in sorted(QUERIES_DIR.glob("*.sql")):
        conteudo = decodificar_bytes_sql(arquivo.read_bytes()).strip()
        itens.append(
            {
                "nome": arquivo.name,
                "aba_sugerida": arquivo.stem[:31],
                "tamanho_bytes": arquivo.stat().st_size,
                "sql": conteudo,
            }
        )
    return itens


@app.get("/", include_in_schema=False)
async def servir_frontend():
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Arquivo frontend/index.html não encontrado.")
    return FileResponse(index_path)


@app.get("/api/contexto")
async def obter_contexto():
    return {
        "banco": inspecionar_banco(),
        "queries_disponiveis": listar_queries_locais(),
    }


@app.post("/api/restaurar-banco")
async def restaurar_banco():
    popular_banco_teste(DEFAULT_DB_PATH)
    return {
        "mensagem": "Banco dados_teste.db restaurado com os dados padrão.",
        "banco": inspecionar_banco(),
    }


@app.post("/api/gerar-excel")
async def gerar_excel(
    arquivos: Annotated[list[UploadFile] | None, File()] = None,
    queries_locais: Annotated[list[str] | None, Form()] = None,
    nome_saida: Annotated[str, Form()] = "vendas.xlsx",
):
    entradas_sql: list[tuple[str, str]] = []
    queries_resolvidas = QUERIES_DIR.resolve()

    for nome_query in queries_locais or []:
        candidato = (QUERIES_DIR / Path(nome_query).name).resolve()
        if candidato.parent != queries_resolvidas or not candidato.is_file() or candidato.suffix.lower() != ".sql":
            raise HTTPException(
                status_code=400,
                detail=f"Arquivo local inválido ou não encontrado em queries/: {nome_query}",
            )
        entradas_sql.append((candidato.name, decodificar_bytes_sql(candidato.read_bytes())))

    for upload in arquivos or []:
        if not upload.filename:
            continue
        nome_seguro = Path(upload.filename).name
        if not nome_seguro.lower().endswith(".sql"):
            raise HTTPException(
                status_code=400,
                detail=f"O arquivo '{nome_seguro}' não possui extensão .sql.",
            )
        conteudo_bytes = await upload.read()
        entradas_sql.append((nome_seguro, decodificar_bytes_sql(conteudo_bytes)))

    if not entradas_sql:
        raise HTTPException(
            status_code=400,
            detail="Envie ao menos um arquivo .sql ou selecione uma consulta de exemplo da pasta queries/.",
        )

    nome_xlsx = normalizar_nome_xlsx(nome_saida)
    caminho_saida = SAIDA_DIR / nome_xlsx

    resultado = executar_lote_sql_para_excel(
        entradas_sql=entradas_sql,
        arquivo_saida=caminho_saida,
        caminho_banco=DEFAULT_DB_PATH,
    )

    if resultado["total_abas_ok"] == 0:
        return JSONResponse(
            status_code=422,
            content={
                **resultado,
                "detail": "Nenhuma aba pôde ser gerada porque todas as consultas retornaram erro.",
            },
        )

    resultado["download_url"] = f"/api/download/{nome_xlsx}"
    return resultado


@app.get("/api/download/{nome_arquivo}")
async def baixar_planilha(nome_arquivo: str):
    saida_resolvida = SAIDA_DIR.resolve()
    candidato = (SAIDA_DIR / Path(nome_arquivo).name).resolve()

    if candidato.parent != saida_resolvida or not candidato.is_file() or candidato.suffix.lower() != ".xlsx":
        raise HTTPException(status_code=404, detail="Planilha não encontrada para download.")

    return FileResponse(
        path=candidato,
        filename=candidato.name,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


# Serve styles.css / app.js na raiz (index.html usa caminhos relativos)
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


def _porta_em_uso(host: str, porta: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.4)
        return sock.connect_ex((host, porta)) == 0


def _api_ja_ativa(url_base: str) -> bool:
    try:
        with urllib.request.urlopen(f"{url_base}/api/contexto", timeout=1.2) as resp:
            return resp.status == 200
    except Exception:
        return False


def _abrir_navegador_quando_pronto(host: str, porta: int) -> None:
    url = f"http://{host}:{porta}"
    for _ in range(40):
        if _porta_em_uso(host, porta):
            webbrowser.open(url)
            return
        time.sleep(0.15)


def iniciar_servidor(host: str = "127.0.0.1", porta: int = 8000) -> None:
    import uvicorn

    abrir_auto = os.environ.get("SQL_EXCEL_NO_BROWSER", "").strip() not in ("1", "true", "yes")
    url_padrao = f"http://{host}:{porta}"

    if _porta_em_uso(host, porta):
        if _api_ja_ativa(url_padrao):
            print(f"Servidor SQL para Excel já está em execução em {url_padrao}")
            if abrir_auto:
                webbrowser.open(url_padrao)
            return
        for candidata in range(porta + 1, porta + 20):
            if not _porta_em_uso(host, candidata):
                porta = candidata
                break

    if abrir_auto:
        threading.Thread(
            target=_abrir_navegador_quando_pronto,
            args=(host, porta),
            daemon=True,
        ).start()

    print(f"Iniciando SQL para Excel em http://{host}:{porta} ...")
    # reload=False evita falha de pipe/multiprocessing no Python WindowsApps (Microsoft Store)
    uvicorn.run(app, host=host, port=porta, reload=False)


if __name__ == "__main__":
    iniciar_servidor()
