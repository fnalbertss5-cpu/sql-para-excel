/* Motor SQL + Gerador OpenXML (.xlsx) 100% client-side para funcionamento
   imediato no Live Server, GitHub Pages ou arquivo local quando o FastAPI não estiver ativo. */
(() => {
  "use strict";

  const QUERIES_PADRAO = [
    {
      nome: "resumo_vendas.sql",
      aba_sugerida: "resumo_vendas",
      sql: "SELECT\n    id,\n    produto,\n    quantidade,\n    valor,\n    quantidade * valor AS total\nFROM vendas;",
    },
    {
      nome: "vendas_altas.sql",
      aba_sugerida: "vendas_altas",
      sql: "SELECT\n    produto,\n    quantidade * valor AS total\nFROM vendas\nWHERE quantidade * valor >= 700;",
    },
  ].map((q) => ({
    ...q,
    tamanho_bytes: new TextEncoder().encode(q.sql).length,
  }));

  const tabelasMemoria = new Map();

  function clonar(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function restaurarBancoPadrao() {
    tabelasMemoria.clear();
    tabelasMemoria.set("vendas", {
      nome: "vendas",
      colunas: ["id", "produto", "quantidade", "valor"],
      registros: [
        { id: 1, produto: "Teclado", quantidade: 3, valor: 250.0 },
        { id: 2, produto: "Mouse", quantidade: 5, valor: 120.0 },
        { id: 3, produto: "Monitor", quantidade: 2, valor: 980.0 },
      ],
    });
  }

  restaurarBancoPadrao();

  function inspecionarBancoLocal() {
    const tabelas = [];
    for (const tab of tabelasMemoria.values()) {
      tabelas.push({
        nome: tab.nome,
        linhas: tab.registros.length,
        colunas: [...tab.colunas],
      });
    }
    return {
      arquivo: "dados_teste.db (Modo Navegador)",
      tabelas,
    };
  }

  function obterContextoLocal() {
    return {
      modo: "navegador",
      banco: inspecionarBancoLocal(),
      queries_disponiveis: clonar(QUERIES_PADRAO),
    };
  }

  function sanitizarNomeAba(nomeBruto, abasUsadas) {
    const limpo = String(nomeBruto || "")
      .replace(/[:\\/?*\[\]]/g, "_")
      .trim()
      .replace(/^'+|'+$/g, "");
    const base = (limpo || "consulta").slice(0, 31);
    let candidato = base;
    let contador = 2;
    while (abasUsadas.has(candidato.toLowerCase())) {
      const sufixo = `_${contador}`;
      candidato = `${base.slice(0, 31 - sufixo.length)}${sufixo}`;
      contador += 1;
    }
    abasUsadas.add(candidato.toLowerCase());
    return candidato;
  }

  /* ========================================================================
     Avaliador SQL leve e seguro (SELECT, WHERE, GROUP BY, ORDER BY, LIMIT,
     CREATE TABLE, INSERT INTO, DELETE FROM)
     ======================================================================== */
  function removerComentariosSql(sql) {
    return sql
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--[^\r\n]*/g, " ");
  }

  function dividirInstrucoesSql(sql) {
    const limpo = removerComentariosSql(sql);
    const partes = [];
    let atual = "";
    let aspasSimples = false;
    let aspasDuplas = false;

    for (let i = 0; i < limpo.length; i += 1) {
      const ch = limpo[i];
      if (ch === "'" && !aspasDuplas) {
        aspasSimples = !aspasSimples;
        atual += ch;
      } else if (ch === '"' && !aspasSimples) {
        aspasDuplas = !aspasDuplas;
        atual += ch;
      } else if (ch === ";" && !aspasSimples && !aspasDuplas) {
        if (atual.trim()) partes.push(atual.trim());
        atual = "";
      } else {
        atual += ch;
      }
    }
    if (atual.trim()) partes.push(atual.trim());
    return partes;
  }

  function dividirPorVirgulaTopo(texto) {
    const itens = [];
    let atual = "";
    let nivel = 0;
    let aspasS = false;
    let aspasD = false;

    for (let i = 0; i < texto.length; i += 1) {
      const ch = texto[i];
      if (ch === "'" && !aspasD) aspasS = !aspasS;
      else if (ch === '"' && !aspasS) aspasD = !aspasD;
      else if (!aspasS && !aspasD) {
        if (ch === "(") nivel += 1;
        else if (ch === ")") nivel = Math.max(0, nivel - 1);
        else if (ch === "," && nivel === 0) {
          itens.push(atual.trim());
          atual = "";
          continue;
        }
      }
      atual += ch;
    }
    if (atual.trim()) itens.push(atual.trim());
    return itens;
  }

  function limparIdentificador(id) {
    return id.trim().replace(/^["`\[](.*)["`\]]$/, "$1");
  }

  function obterCampoLinha(linha, nomeColuna) {
    const alvo = limparIdentificador(nomeColuna).split(".").pop().toLowerCase();
    for (const chave of Object.keys(linha)) {
      if (chave.toLowerCase() === alvo) return linha[chave];
    }
    return undefined;
  }

  function tokenizarExpressao(expr) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (ch === "'") {
        let str = "";
        i += 1;
        while (i < expr.length) {
          if (expr[i] === "'" && expr[i + 1] === "'") {
            str += "'";
            i += 2;
          } else if (expr[i] === "'") {
            i += 1;
            break;
          } else {
            str += expr[i];
            i += 1;
          }
        }
        tokens.push({ tipo: "str", valor: str });
        continue;
      }
      if (ch === '"') {
        let id = "";
        i += 1;
        while (i < expr.length && expr[i] !== '"') {
          id += expr[i];
          i += 1;
        }
        i += 1;
        tokens.push({ tipo: "id", valor: id });
        continue;
      }
      const doisChars = expr.slice(i, i + 2);
      if ([">=", "<=", "!=", "<>", "||"].includes(doisChars)) {
        tokens.push({ tipo: "op", valor: doisChars === "<>" ? "!=" : doisChars });
        i += 2;
        continue;
      }
      if (["(", ")", ",", "+", "-", "*", "/", "%", "=", ">", "<"].includes(ch)) {
        tokens.push({ tipo: "op", valor: ch });
        i += 1;
        continue;
      }
      const numMatch = expr.slice(i).match(/^\d+(?:\.\d+)?/);
      if (numMatch) {
        tokens.push({ tipo: "num", valor: Number(numMatch[0]) });
        i += numMatch[0].length;
        continue;
      }
      const idMatch = expr.slice(i).match(/^[A-Za-z_À-ÿ][A-Za-z0-9_À-ÿ.]*/);
      if (idMatch) {
        tokens.push({ tipo: "id", valor: idMatch[0] });
        i += idMatch[0].length;
        continue;
      }
      throw new Error(`Símbolo inesperado na expressão SQL: "${ch}"`);
    }
    return tokens;
  }

  function avaliarExpressaoSql(exprTexto, linha, grupoLinhas = null) {
    const tokens = tokenizarExpressao(exprTexto);
    let pos = 0;

    function espiar() {
      return tokens[pos] || null;
    }
    function consumir() {
      const t = tokens[pos];
      pos += 1;
      return t;
    }
    function ehPalavra(t, palavra) {
      return t && t.tipo === "id" && t.valor.toUpperCase() === palavra;
    }

    function parseOr() {
      let esq = parseAnd();
      while (ehPalavra(espiar(), "OR")) {
        consumir();
        const dir = parseAnd();
        esq = Boolean(esq) || Boolean(dir);
      }
      return esq;
    }

    function parseAnd() {
      let esq = parseNot();
      while (ehPalavra(espiar(), "AND")) {
        consumir();
        const dir = parseNot();
        esq = Boolean(esq) && Boolean(dir);
      }
      return esq;
    }

    function parseNot() {
      if (ehPalavra(espiar(), "NOT")) {
        consumir();
        return !Boolean(parseNot());
      }
      return parseComparacao();
    }

    function parseComparacao() {
      let esq = parseSoma();
      const t = espiar();
      if (!t) return esq;

      if (ehPalavra(t, "IS")) {
        consumir();
        let negado = false;
        if (ehPalavra(espiar(), "NOT")) {
          negado = true;
          consumir();
        }
        if (ehPalavra(espiar(), "NULL")) {
          consumir();
          const ehNulo = esq === null || esq === undefined;
          return negado ? !ehNulo : ehNulo;
        }
      }

      if (ehPalavra(t, "LIKE")) {
        consumir();
        const padrao = String(parseSoma() ?? "");
        const regex = new RegExp(
          "^" +
            padrao
              .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
              .replace(/%/g, ".*")
              .replace(/_/g, ".") +
            "$",
          "i"
        );
        return regex.test(String(esq ?? ""));
      }

      if (ehPalavra(t, "IN")) {
        consumir();
        if (espiar()?.valor !== "(") throw new Error("Esperado '(' após IN.");
        consumir();
        const lista = [];
        while (espiar() && espiar().valor !== ")") {
          lista.push(parseSoma());
          if (espiar()?.valor === ",") consumir();
        }
        if (espiar()?.valor === ")") consumir();
        return lista.includes(esq);
      }

      if (ehPalavra(t, "BETWEEN")) {
        consumir();
        const min = parseSoma();
        if (!ehPalavra(espiar(), "AND")) throw new Error("Esperado AND no BETWEEN.");
        consumir();
        const max = parseSoma();
        return esq >= min && esq <= max;
      }

      if (t.tipo === "op" && ["=", "!=", ">", "<", ">=", "<="].includes(t.valor)) {
        const op = consumir().valor;
        const dir = parseSoma();
        if (esq === null || dir === null || esq === undefined || dir === undefined) {
          return false;
        }
        if (op === "=") return esq === dir;
        if (op === "!=") return esq !== dir;
        if (op === ">") return esq > dir;
        if (op === "<") return esq < dir;
        if (op === ">=") return esq >= dir;
        if (op === "<=") return esq <= dir;
      }
      return esq;
    }

    function parseSoma() {
      let esq = parseMult();
      while (espiar()?.tipo === "op" && ["+", "-", "||"].includes(espiar().valor)) {
        const op = consumir().valor;
        const dir = parseMult();
        if (op === "||") esq = `${esq ?? ""}${dir ?? ""}`;
        else if (esq === null || dir === null) esq = null;
        else if (op === "+") esq = Number(esq) + Number(dir);
        else esq = Number(esq) - Number(dir);
      }
      return esq;
    }

    function parseMult() {
      let esq = parseUnario();
      while (espiar()?.tipo === "op" && ["*", "/", "%"].includes(espiar().valor)) {
        const op = consumir().valor;
        const dir = parseUnario();
        if (esq === null || dir === null) esq = null;
        else if (op === "*") esq = Number(esq) * Number(dir);
        else if (op === "/") esq = Number(dir) === 0 ? null : Number(esq) / Number(dir);
        else esq = Number(esq) % Number(dir);
      }
      return esq;
    }

    function parseUnario() {
      if (espiar()?.tipo === "op" && espiar().valor === "-") {
        consumir();
        const v = parseUnario();
        return v === null ? null : -Number(v);
      }
      if (espiar()?.tipo === "op" && espiar().valor === "+") {
        consumir();
        return Number(parseUnario());
      }
      return parsePrimario();
    }

    function parsePrimario() {
      const t = consumir();
      if (!t) throw new Error("Expressão SQL incompleta.");

      if (t.tipo === "num" || t.tipo === "str") return t.valor;

      if (t.tipo === "op" && t.valor === "(") {
        const val = parseOr();
        if (espiar()?.valor === ")") consumir();
        return val;
      }

      if (t.tipo === "id") {
        const upper = t.valor.toUpperCase();
        if (upper === "NULL") return null;
        if (upper === "TRUE") return true;
        if (upper === "FALSE") return false;

        if (espiar()?.tipo === "op" && espiar().valor === "(") {
          consumir(); // '('
          const linhasGrupo = grupoLinhas || (linha ? [linha] : []);

          if (upper === "COUNT" && espiar()?.valor === "*") {
            consumir();
            if (espiar()?.valor === ")") consumir();
            return linhasGrupo.length;
          }

          // Extrai texto bruto dos argumentos para funções agregadas ou escalares
          const args = [];
          if (espiar()?.valor !== ")") {
            // Reconstrói ou avalia argumentos
            if (["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(upper)) {
              const inicioArg = pos;
              let nivel = 1;
              while (pos < tokens.length && nivel > 0) {
                if (tokens[pos].valor === "(") nivel += 1;
                else if (tokens[pos].valor === ")") nivel -= 1;
                pos += 1;
              }
              const subTokens = tokens.slice(inicioArg, pos - 1);
              const subExpr = subTokens
                .map((tk) => (tk.tipo === "str" ? `'${tk.valor}'` : String(tk.valor)))
                .join(" ");
              const valores = linhasGrupo
                .map((r) => avaliarExpressaoSql(subExpr, r, null))
                .filter((v) => v !== null && v !== undefined);

              if (upper === "COUNT") return valores.length;
              if (!valores.length) return null;
              if (upper === "SUM") return valores.reduce((a, b) => a + Number(b), 0);
              if (upper === "AVG") {
                return valores.reduce((a, b) => a + Number(b), 0) / valores.length;
              }
              if (upper === "MIN") return valores.reduce((a, b) => (b < a ? b : a));
              if (upper === "MAX") return valores.reduce((a, b) => (b > a ? b : a));
            }

            while (espiar() && espiar().valor !== ")") {
              args.push(parseOr());
              if (espiar()?.valor === ",") consumir();
            }
          }
          if (espiar()?.valor === ")") consumir();

          if (upper === "UPPER") return args[0] == null ? null : String(args[0]).toUpperCase();
          if (upper === "LOWER") return args[0] == null ? null : String(args[0]).toLowerCase();
          if (upper === "COALESCE" || upper === "IFNULL") {
            return args.find((v) => v !== null && v !== undefined) ?? null;
          }
          if (upper === "ROUND") {
            if (args[0] == null) return null;
            const casas = Number(args[1] ?? 0);
            const fator = 10 ** casas;
            return Math.round(Number(args[0]) * fator) / fator;
          }
          if (upper === "ABS") return args[0] == null ? null : Math.abs(Number(args[0]));
          if (upper === "LENGTH") return args[0] == null ? null : String(args[0]).length;
          throw new Error(`Função SQL não suportada no modo navegador: ${t.valor}()`);
        }

        const valorCampo = obterCampoLinha(linha || {}, t.valor);
        if (valorCampo === undefined) {
          throw new Error(`Coluna não encontrada: ${t.valor}`);
        }
        return valorCampo;
      }

      throw new Error(`Token inesperado em SQL: ${t.valor}`);
    }

    return parseOr();
  }

  function executarSelect(instrucao) {
    const mFrom = instrucao.match(/^SELECT\s+(DISTINCT\s+)?([\s\S]+?)\s+FROM\s+([\s\S]+)$/i);
    if (!mFrom) {
      throw new Error("Sintaxe SELECT inválida. Esperado: SELECT ... FROM <tabela>.");
    }
    const usarDistinct = Boolean(mFrom[1]);
    const listaSelectTexto = mFrom[2].trim();
    let resto = mFrom[3].trim();

    let limite = null;
    const mLimit = resto.match(/\s+LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?\s*$/i);
    let offset = 0;
    if (mLimit) {
      limite = Number(mLimit[1]);
      offset = Number(mLimit[2] || 0);
      resto = resto.slice(0, mLimit.index).trim();
    }

    let orderByTexto = null;
    const mOrder = resto.match(/\s+ORDER\s+BY\s+([\s\S]+)$/i);
    if (mOrder) {
      orderByTexto = mOrder[1].trim();
      resto = resto.slice(0, mOrder.index).trim();
    }

    let groupByTexto = null;
    const mGroup = resto.match(/\s+GROUP\s+BY\s+([\s\S]+)$/i);
    if (mGroup) {
      groupByTexto = mGroup[1].trim();
      resto = resto.slice(0, mGroup.index).trim();
    }

    let whereTexto = null;
    const mWhere = resto.match(/\s+WHERE\s+([\s\S]+)$/i);
    if (mWhere) {
      whereTexto = mWhere[1].trim();
      resto = resto.slice(0, mWhere.index).trim();
    }

    const nomeTabela = limparIdentificador(resto.split(/\s+/)[0]).toLowerCase();
    const tabela = tabelasMemoria.get(nomeTabela);
    if (!tabela) {
      throw new Error(`no such table: ${resto.split(/\s+/)[0]}`);
    }

    let linhasFiltradas = tabela.registros.map((r) => ({ ...r }));
    if (whereTexto) {
      linhasFiltradas = linhasFiltradas.filter((r) => Boolean(avaliarExpressaoSql(whereTexto, r)));
    }

    const itensProjecao = dividirPorVirgulaTopo(listaSelectTexto);
    const temAgregacao = /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(listaSelectTexto);

    let grupos = null;
    if (groupByTexto) {
      const colsGrupo = dividirPorVirgulaTopo(groupByTexto);
      const mapaGrupos = new Map();
      for (const r of linhasFiltradas) {
        const chave = JSON.stringify(colsGrupo.map((c) => avaliarExpressaoSql(c, r)));
        if (!mapaGrupos.has(chave)) mapaGrupos.set(chave, []);
        mapaGrupos.get(chave).push(r);
      }
      grupos = Array.from(mapaGrupos.values());
    } else if (temAgregacao) {
      grupos = [linhasFiltradas];
    }

    const colunasSaida = [];
    const registrosSaida = [];

    function projetar(linhaRef, grupoRef) {
      const obj = {};
      for (const item of itensProjecao) {
        if (item === "*") {
          for (const col of tabela.colunas) {
            if (!colunasSaida.includes(col)) colunasSaida.push(col);
            obj[col] = linhaRef ? linhaRef[col] ?? null : null;
          }
          continue;
        }
        const mAlias =
          item.match(/^([\s\S]+?)\s+AS\s+("[^"]+"|[A-Za-z_À-ÿ][A-Za-z0-9_À-ÿ]*)$/i) ||
          item.match(/^([\s\S]+?\))\s+("[^"]+"|[A-Za-z_À-ÿ][A-Za-z0-9_À-ÿ]*)$/i);
        const expr = mAlias ? mAlias[1].trim() : item.trim();
        const nomeCol = limparIdentificador(mAlias ? mAlias[2] : expr);
        if (!colunasSaida.includes(nomeCol)) colunasSaida.push(nomeCol);
        obj[nomeCol] = lineOrGroupEval(expr, linhaRef, grupoRef);
      }
      return obj;
    }

    function lineOrGroupEval(expr, linhaRef, grupoRef) {
      const val = avaliarExpressaoSql(expr, linhaRef, grupoRef);
      return typeof val === "boolean" ? (val ? 1 : 0) : val;
    }

    if (grupos) {
      if (grupos.length === 1 && grupos[0].length === 0 && !groupByTexto) {
        registrosSaida.push(projetar({}, []));
      } else {
        for (const g of grupos) {
          if (!g.length) continue;
          registrosSaida.push(projetar(g[0], g));
        }
      }
    } else {
      if (!linhasFiltradas.length) {
        // Descobre os nomes das colunas mesmo quando há 0 linhas
        for (const item of itensProjecao) {
          if (item === "*") {
            for (const col of tabela.colunas) {
              if (!colunasSaida.includes(col)) colunasSaida.push(col);
            }
          } else {
            const mAlias = item.match(/^([\s\S]+?)\s+AS\s+("[^"]+"|[A-Za-z_À-ÿ][A-Za-z0-9_À-ÿ]*)$/i);
            const nomeCol = limparIdentificador(mAlias ? mAlias[2] : item);
            if (!colunasSaida.includes(nomeCol)) colunasSaida.push(nomeCol);
          }
        }
      } else {
        for (const r of linhasFiltradas) {
          registrosSaida.push(projetar(r, null));
        }
      }
    }

    let resultado = registrosSaida;

    if (usarDistinct) {
      const vistos = new Set();
      resultado = resultado.filter((r) => {
        const k = JSON.stringify(r);
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      });
    }

    if (orderByTexto) {
      const criterios = dividirPorVirgulaTopo(orderByTexto).map((c) => {
        const m = c.match(/^([\s\S]+?)(?:\s+(ASC|DESC))?$/i);
        return {
          expr: m[1].trim(),
          desc: (m[2] || "ASC").toUpperCase() === "DESC",
        };
      });
      resultado.sort((a, b) => {
        for (const crit of criterios) {
          const va = obterCampoLinha(a, crit.expr) ?? avaliarExpressaoSql(crit.expr, a);
          const vb = obterCampoLinha(b, crit.expr) ?? avaliarExpressaoSql(crit.expr, b);
          if (va === vb) continue;
          if (va === null) return 1;
          if (vb === null) return -1;
          const cmp = va < vb ? -1 : 1;
          return crit.desc ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (limite !== null) {
      resultado = resultado.slice(offset, offset + limite);
    }

    return { colunas: colunasSaida, registros: resultado };
  }

  function executarDdlOuDml(instrucao) {
    const mCreate = instrucao.match(
      /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_"`.]+)\s*\(([\s\S]+)\)$/i
    );
    if (mCreate) {
      const nomeRaw = limparIdentificador(mCreate[1]);
      const chave = nomeRaw.toLowerCase();
      if (!tabelasMemoria.has(chave) || !/IF\s+NOT\s+EXISTS/i.test(instrucao)) {
        const defs = dividirPorVirgulaTopo(mCreate[2]);
        const colunas = defs
          .map((d) => d.trim())
          .filter((d) => !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT)\b/i.test(d))
          .map((d) => limparIdentificador(d.split(/\s+/)[0]));
        tabelasMemoria.set(chave, { nome: nomeRaw, colunas, registros: [] });
      }
      return null;
    }

    const mInsert = instrucao.match(
      /^INSERT\s+INTO\s+([A-Za-z0-9_"`.]+)\s*(?:\(([^)]+)\))?\s*VALUES\s*([\s\S]+)$/i
    );
    if (mInsert) {
      const chave = limparIdentificador(mInsert[1]).toLowerCase();
      const tab = tabelasMemoria.get(chave);
      if (!tab) throw new Error(`no such table: ${mInsert[1]}`);
      const cols = mInsert[2]
        ? dividirPorVirgulaTopo(mInsert[2]).map(limparIdentificador)
        : [...tab.colunas];

      const tuplasTexto = [];
      let nivel = 0;
      let atual = "";
      let aspas = false;
      for (const ch of mInsert[3]) {
        if (ch === "'") aspas = !aspas;
        if (!aspas && ch === "(") {
          if (nivel > 0) atual += ch;
          nivel += 1;
        } else if (!aspas && ch === ")") {
          nivel -= 1;
          if (nivel === 0) {
            tuplasTexto.push(atual);
            atual = "";
          } else {
            atual += ch;
          }
        } else if (nivel > 0) {
          atual += ch;
        }
      }

      for (const tupla of tuplasTexto) {
        const vals = dividirPorVirgulaTopo(tupla).map((v) => avaliarExpressaoSql(v, {}));
        const novo = {};
        for (const c of tab.colunas) novo[c] = null;
        cols.forEach((c, idx) => {
          novo[c] = vals[idx] ?? null;
        });
        if (novo.id === null && tab.colunas.includes("id")) {
          const maiorId = tab.registros.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
          novo.id = maiorId + 1;
        }
        tab.registros.push(novo);
      }
      return null;
    }

    const mDelete = instrucao.match(/^DELETE\s+FROM\s+([A-Za-z0-9_"`.]+)(?:\s+WHERE\s+([\s\S]+))?$/i);
    if (mDelete) {
      const chave = limparIdentificador(mDelete[1]).toLowerCase();
      const tab = tabelasMemoria.get(chave);
      if (!tab) throw new Error(`no such table: ${mDelete[1]}`);
      if (!mDelete[2]) tab.registros = [];
      else {
        tab.registros = tab.registros.filter((r) => !Boolean(avaliarExpressaoSql(mDelete[2], r)));
      }
      return null;
    }

    throw new Error("Apenas consultas SELECT (ou CREATE/INSERT/DELETE) são suportadas.");
  }

  function executarScriptSql(sqlBruto) {
    const instrucoes = dividirInstrucoesSql(sqlBruto);
    if (!instrucoes.length) {
      throw new Error("O arquivo SQL está vazio.");
    }
    let ultimoSelect = null;
    for (const inst of instrucoes) {
      if (/^SELECT\b/i.test(inst)) {
        ultimoSelect = executarSelect(inst);
      } else {
        executarDdlOuDml(inst);
      }
    }
    if (!ultimoSelect) {
      throw new Error("O script SQL não contém nenhuma consulta SELECT para exportar.");
    }
    return ultimoSelect;
  }

  /* ========================================================================
     Gerador OpenXML (.xlsx) Multiabas Puro (ZIP STORE + CRC32, ECMA-376)
     ======================================================================== */
  const TABELA_CRC32 = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function calcularCrc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = TABELA_CRC32[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function escaparXml(texto) {
    return String(texto)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function colunaParaLetraExcel(indice1) {
    let n = indice1;
    let letras = "";
    while (n > 0) {
      const resto = (n - 1) % 26;
      letras = String.fromCharCode(65 + resto) + letras;
      n = Math.floor((n - 1) / 26);
    }
    return letras;
  }

  function montarXmlPlanilha(colunas, registros) {
    const larguras = colunas.map((col) => {
      const amostra = registros.slice(0, 100).map((r) => String(r[col] ?? ""));
      const maior = Math.max(String(col).length, ...amostra.map((s) => s.length), 10);
      return Math.min(Math.max(maior + 4, 12), 45);
    });

    const colsXml = colunas.length
      ? `<cols>${larguras
          .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
          .join("")}</cols>`
      : "";

    const linhasXml = [];

    if (colunas.length) {
      const celulasCabecalho = colunas
        .map((col, idx) => {
          const ref = `${colunaParaLetraExcel(idx + 1)}1`;
          return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escaparXml(col)}</t></is></c>`;
        })
        .join("");
      linhasXml.push(`<row r="1">${celulasCabecalho}</row>`);
    }

    registros.forEach((reg, rowIdx) => {
      const numLinha = rowIdx + 2;
      const celulas = colunas
        .map((col, colIdx) => {
          const ref = `${colunaParaLetraExcel(colIdx + 1)}${numLinha}`;
          const val = reg[col];
          if (val === null || val === undefined) {
            return "";
          }
          if (typeof val === "number" && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(val)}</t></is></c>`;
        })
        .filter(Boolean)
        .join("");
      linhasXml.push(`<row r="${numLinha}">${celulas}</row>`);
    });

    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      colsXml +
      `<sheetData>${linhasXml.join("")}</sheetData>` +
      `</worksheet>`
    );
  }

  function empacotarZipStore(arquivos) {
    const encoder = new TextEncoder();
    const entradas = arquivos.map((arq) => {
      const nomeBytes = encoder.encode(arq.caminho);
      const dadosBytes = typeof arq.conteudo === "string" ? encoder.encode(arq.conteudo) : arq.conteudo;
      const crc = calcularCrc32(dadosBytes);
      return { nomeBytes, dadosBytes, crc, offsetLocal: 0 };
    });

    let tamanhoLocal = 0;
    let tamanhoCentral = 0;
    for (const e of entradas) {
      e.offsetLocal = tamanhoLocal;
      tamanhoLocal += 30 + e.nomeBytes.length + e.dadosBytes.length;
      tamanhoCentral += 46 + e.nomeBytes.length;
    }

    const total = tamanhoLocal + tamanhoCentral + 22;
    const buffer = new ArrayBuffer(total);
    const view = new DataView(buffer);
    const u8 = new Uint8Array(buffer);
    let offset = 0;

    for (const e of entradas) {
      view.setUint32(offset, 0x04034b50, true); // Local file header signature
      view.setUint16(offset + 4, 20, true); // Version needed
      view.setUint16(offset + 6, 0x0800, true); // UTF-8 flag
      view.setUint16(offset + 8, 0, true); // Method 0 = STORE
      view.setUint16(offset + 10, 0, true); // Mod time
      view.setUint16(offset + 12, 0x5821, true); // Mod date
      view.setUint32(offset + 14, e.crc, true);
      view.setUint32(offset + 18, e.dadosBytes.length, true);
      view.setUint32(offset + 22, e.dadosBytes.length, true);
      view.setUint16(offset + 26, e.nomeBytes.length, true);
      view.setUint16(offset + 28, 0, true);
      offset += 30;
      u8.set(e.nomeBytes, offset);
      offset += e.nomeBytes.length;
      u8.set(e.dadosBytes, offset);
      offset += e.dadosBytes.length;
    }

    const inicioCentral = offset;
    for (const e of entradas) {
      view.setUint32(offset, 0x02014b50, true); // Central directory signature
      view.setUint16(offset + 4, 20, true); // Version made by
      view.setUint16(offset + 6, 20, true); // Version needed
      view.setUint16(offset + 8, 0x0800, true); // UTF-8 flag
      view.setUint16(offset + 10, 0, true); // STORE
      view.setUint16(offset + 12, 0, true);
      view.setUint16(offset + 14, 0x5821, true);
      view.setUint32(offset + 16, e.crc, true);
      view.setUint32(offset + 20, e.dadosBytes.length, true);
      view.setUint32(offset + 24, e.dadosBytes.length, true);
      view.setUint16(offset + 28, e.nomeBytes.length, true);
      view.setUint16(offset + 30, 0, true);
      view.setUint16(offset + 32, 0, true);
      view.setUint16(offset + 34, 0, true);
      view.setUint16(offset + 36, 0, true);
      view.setUint32(offset + 38, 0, true);
      view.setUint32(offset + 42, e.offsetLocal, true);
      offset += 46;
      u8.set(e.nomeBytes, offset);
      offset += e.nomeBytes.length;
    }

    // End of central directory record
    view.setUint32(offset, 0x06054b50, true);
    view.setUint16(offset + 4, 0, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, entradas.length, true);
    view.setUint16(offset + 10, entradas.length, true);
    view.setUint32(offset + 12, tamanhoCentral, true);
    view.setUint32(offset + 16, inicioCentral, true);
    view.setUint16(offset + 20, 0, true);

    return u8;
  }

  function gerarBytesXlsx(abasValidas) {
    const overridesSheets = abasValidas
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join("");

    const contentTypes =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      overridesSheets +
      `</Types>`;

    const rootRels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`;

    const sheetsXml = abasValidas
      .map(
        (aba, i) =>
          `<sheet name="${escaparXml(aba.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join("");

    const workbookXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${sheetsXml}</sheets>` +
      `</workbook>`;

    const wbRelsItens = abasValidas
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join("");

    const workbookRels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      wbRelsItens +
      `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`;

    const stylesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="2">` +
      `<font><sz val="11"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
      `</fonts>` +
      `<fills count="2">` +
      `<fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `</fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="2">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
      `</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`;

    const arquivos = [
      { caminho: "[Content_Types].xml", conteudo: contentTypes },
      { caminho: "_rels/.rels", conteudo: rootRels },
      { caminho: "xl/workbook.xml", conteudo: workbookXml },
      { caminho: "xl/_rels/workbook.xml.rels", conteudo: workbookRels },
      { caminho: "xl/styles.xml", conteudo: stylesXml },
    ];

    abasValidas.forEach((aba, i) => {
      arquivos.push({
        caminho: `xl/worksheets/sheet${i + 1}.xml`,
        conteudo: montarXmlPlanilha(aba.colunas, aba.registros),
      });
    });

    return empacotarZipStore(arquivos);
  }

  function normalizarNomeXlsx(nomeBruto) {
    const base = String(nomeBruto || "vendas.xlsx")
      .trim()
      .split(/[\\/]/)
      .pop()
      .replace(/[^A-Za-z0-9._-]+/g, "_");
    const stem = base.replace(/\.xlsx$/i, "") || "vendas";
    return `${stem.slice(0, 60)}.xlsx`;
  }

  function executarLoteLocal(entradasSql, nomeSaida = "vendas.xlsx", limitePrevia = 200) {
    const abasUsadas = new Set();
    const resultadosAbas = [];
    const abasValidas = [];

    for (const [nomeOrigem, consultaSql] of entradasSql) {
      const stem = String(nomeOrigem).replace(/\.[^.]+$/, "");
      const nomeAba = sanitizarNomeAba(stem, abasUsadas);
      const sqlLimpo = String(consultaSql || "").trim();

      if (!sqlLimpo) {
        resultadosAbas.push({
          aba: nomeAba,
          arquivo_origem: nomeOrigem,
          linhas: 0,
          colunas: [],
          previa: [],
          previa_truncada: false,
          sql: consultaSql,
          status: "erro",
          erro: "O arquivo SQL está vazio.",
        });
        continue;
      }

      try {
        const { colunas, registros } = executarScriptSql(sqlLimpo);
        abasValidas.push({ nome: nomeAba, colunas, registros });
        resultadosAbas.push({
          aba: nomeAba,
          arquivo_origem: nomeOrigem,
          linhas: registros.length,
          colunas,
          previa: registros.slice(0, limitePrevia),
          previa_truncada: registros.length > limitePrevia,
          sql: sqlLimpo,
          status: "ok",
          erro: null,
        });
      } catch (err) {
        resultadosAbas.push({
          aba: nomeAba,
          arquivo_origem: nomeOrigem,
          linhas: 0,
          colunas: [],
          previa: [],
          previa_truncada: false,
          sql: sqlLimpo,
          status: "erro",
          erro: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const nomeArquivo = normalizarNomeXlsx(nomeSaida);
    let xlsxBytes = null;
    if (abasValidas.length > 0) {
      xlsxBytes = gerarBytesXlsx(abasValidas);
    }

    const totalLinhas = resultadosAbas
      .filter((r) => r.status === "ok")
      .reduce((acc, r) => acc + r.linhas, 0);

    return {
      modo: "navegador",
      arquivo_gerado: abasValidas.length ? `saida/${nomeArquivo}` : null,
      nome_arquivo: abasValidas.length ? nomeArquivo : null,
      total_arquivos: entradasSql.length,
      total_abas_ok: abasValidas.length,
      total_erros: entradasSql.length - abasValidas.length,
      total_linhas: totalLinhas,
      abas: resultadosAbas,
      xlsx_bytes: xlsxBytes,
    };
  }

  const apiPublica = {
    QUERIES_PADRAO,
    obterContextoLocal,
    restaurarBancoLocal() {
      restaurarBancoPadrao();
      return {
        mensagem: "Banco dados_teste.db restaurado com os dados padrão.",
        banco: inspecionarBancoLocal(),
      };
    },
    executarLoteLocal,
    gerarBytesXlsx,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.SqlExcelOfflineEngine = apiPublica;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = apiPublica;
  }
})();
