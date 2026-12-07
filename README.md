# SQL para Excel — Motor Python (FastAPI) + Interface Web Autônoma

Aplicação web e motor de automação em Python para executar múltiplos arquivos `.sql` em lote, pré-visualizar os dados gerados por aba no navegador e exportar uma planilha `.xlsx` multiabas.

Funciona tanto conectada ao **backend Python (FastAPI + SQLAlchemy + Pandas + OpenPyXL)** quanto diretamente no navegador (**Live Server, GitHub Pages ou arquivo local**) através do motor SQL + gerador `.xlsx` integrado no frontend.

## Estrutura do Projeto

```text
sql-para-excel/
├── .vscode/
│   ├── launch.json         # Execução em 1 clique com F5 no VS Code
│   └── settings.json       # Configuração do Live Server (/frontend) e CSS moderno
├── frontend/
│   ├── index.html          # Interface web acessível e responsiva
│   ├── styles.css          # Estilos modernos (Container Queries, Sticky Table, Tabs)
│   ├── offline-engine.js   # Motor SQL e gerador OpenXML (.xlsx) client-side
│   └── app.js              # Upload .sql, pré-visualização por aba e integração HTTP/Offline
├── queries/
│   ├── resumo_vendas.sql   # Consulta de resumo completo
│   └── vendas_altas.sql    # Consulta filtrada (total >= 700)
├── saida/
│   └── vendas.xlsx         # Planilhas geradas automaticamente pelo motor Python
├── api.py                  # Servidor FastAPI que integra o Frontend ao Motor Python
├── criar_banco.py          # Cria/restaura o banco SQLite dados_teste.db
├── dados_teste.db          # Banco SQLite de testes
├── index.html              # Redirecionamento automático da raiz para frontend/
├── main.py                 # Motor principal SQL -> Excel (SQLAlchemy + Pandas + OpenPyXL)
└── requirements.txt        # Dependências Python do projeto
```

## Como Executar

### Opção 1 — Com Backend Python Completo (FastAPI)
1. Instale as dependências (caso ainda não estejam instaladas):
   ```powershell
   python -m pip install -r requirements.txt
   ```
2. Inicie o servidor (ele abre automaticamente `http://127.0.0.1:8000` no navegador, ou aperte **F5** no VS Code):
   ```powershell
   python api.py
   ```
   - Interface Web: http://127.0.0.1:8000
   - Documentação interativa da API (Swagger): http://127.0.0.1:8000/docs

### Opção 2 — Direto no Navegador (Live Server / GitHub Pages)
- No VS Code, clique em **Go Live** (extensão Live Server), ou abra `frontend/index.html` diretamente no navegador. Mesmo sem o servidor Python ligado, a interface carrega o banco de demonstração, executa consultas SQL e gera o arquivo `.xlsx` multiabas para download.
