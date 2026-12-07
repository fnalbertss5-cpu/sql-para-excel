(() => {
  "use strict";

  const ehAmbienteLocal =
    location.protocol === "file:" ||
    location.hostname === "127.0.0.1" ||
    location.hostname === "localhost" ||
    location.hostname === "";

  const API_BASE =
    location.port === "8000"
      ? ""
      : ehAmbienteLocal
      ? "http://127.0.0.1:8000"
      : null;

  const motorLocal = globalThis.SqlExcelOfflineEngine || null;

  const estado = {
    modoExecucao: "api", // "api" | "navegador"
    urlBlobAtual: null,
    arquivosUpload: [],
    queriesDisponiveis: [],
    observadorScroller: null,
  };

  const el = {
    dbTexto: document.getElementById("db-texto"),
    statusDot: document.querySelector("#db-info .status-dot"),
    btnRestaurarBanco: document.getElementById("btn-restaurar-banco"),
    anuncioStatus: document.getElementById("anuncio-status"),
    form: document.getElementById("form-gerador"),
    alertaForm: document.getElementById("alerta-formulario"),
    dropzone: document.getElementById("dropzone"),
    inputArquivos: document.getElementById("input-arquivos"),
    blocoFilaUploads: document.getElementById("bloco-fila-uploads"),
    contadorUploads: document.getElementById("contador-uploads"),
    listaUploads: document.getElementById("lista-uploads"),
    btnLimparUploads: document.getElementById("btn-limpar-uploads"),
    containerQueriesLocais: document.getElementById("container-queries-locais"),
    btnMarcarTodas: document.getElementById("btn-marcar-todas"),
    btnDesmarcarTodas: document.getElementById("btn-desmarcar-todas"),
    inputNomeSaida: document.getElementById("nome-saida"),
    erroNomeSaida: document.getElementById("erro-nome-saida"),
    btnExecutar: document.getElementById("btn-executar"),
    textoBtnExecutar: document.getElementById("texto-btn-executar"),
    barraProgressoWrap: document.getElementById("barra-progresso-wrap"),
    linkDownloadXlsx: document.getElementById("link-download-xlsx"),
    textoDownloadXlsx: document.getElementById("texto-download-xlsx"),
    estadoVazio: document.getElementById("estado-vazio"),
    conteudoResultados: document.getElementById("conteudo-resultados"),
    kpiArquivo: document.getElementById("kpi-arquivo"),
    kpiAbas: document.getElementById("kpi-abas"),
    kpiLinhas: document.getElementById("kpi-linhas"),
    kpiStatus: document.getElementById("kpi-status"),
    gradeResumoAbas: document.getElementById("grade-resumo-abas"),
    blocoPreviaAbas: document.getElementById("bloco-previa-abas"),
    listaAbas: document.getElementById("lista-abas"),
    paineisAbas: document.getElementById("paineis-abas"),
    codigoJsonApi: document.getElementById("codigo-json-api"),
  };

  const formatadorInteiro = new Intl.NumberFormat("pt-BR");
  const formatadorDecimal = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });

  const suportaFocusGroupNativo = Object.hasOwn(HTMLElement.prototype, "focusGroup");

  function definirIndicadorConexao(modo) {
    if (!el.statusDot) return;
    el.statusDot.classList.remove("is-local", "is-error");
    if (modo === "navegador") {
      el.statusDot.classList.add("is-local");
    } else if (modo === "erro") {
      el.statusDot.classList.add("is-error");
    }
  }

  function fetchComTimeout(url, opcoes = {}, timeoutMs = 1500) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...opcoes, signal: controller.signal }).finally(() => {
      window.clearTimeout(timer);
    });
  }

  function limparUrlBlobAnterior() {
    if (estado.urlBlobAtual) {
      URL.revokeObjectURL(estado.urlBlobAtual);
      estado.urlBlobAtual = null;
    }
  }

  function anunciarPolite(mensagem) {
    el.anuncioStatus.textContent = "";
    window.setTimeout(() => {
      el.anuncioStatus.textContent = mensagem;
    }, 40);
  }

  function mostrarAlertaFormulario(mensagem) {
    if (!mensagem) {
      el.alertaForm.hidden = true;
      el.alertaForm.textContent = "";
      return;
    }
    el.alertaForm.textContent = mensagem;
    el.alertaForm.hidden = false;
  }

  function formatarBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function formatarValorCelula(valor) {
    if (valor === null || valor === undefined) {
      return { texto: "NULL", ehNulo: true, ehNumero: false };
    }
    if (typeof valor === "number") {
      const texto = Number.isInteger(valor)
        ? formatadorInteiro.format(valor)
        : formatadorDecimal.format(valor);
      return { texto, ehNulo: false, ehNumero: true };
    }
    return { texto: String(valor), ehNulo: false, ehNumero: false };
  }

  /* ==========================================================================
     Contexto inicial: Banco SQLite (API FastAPI ou Motor Local no Navegador)
     ========================================================================== */
  function atualizarResumoBanco(banco) {
    if (!banco || !Array.isArray(banco.tabelas)) {
      el.dbTexto.textContent = "Banco indisponível";
      definirIndicadorConexao("erro");
      return;
    }
    const detalhes = banco.tabelas
      .map((t) => `${t.nome} (${formatadorInteiro.format(t.linhas)} reg.)`)
      .join(", ");
    el.dbTexto.textContent = detalhes
      ? `${banco.arquivo} • ${detalhes}`
      : `${banco.arquivo} (sem tabelas)`;
  }

  function renderizarQueriesLocais(queries) {
    el.containerQueriesLocais.replaceChildren();

    if (!queries.length) {
      const p = document.createElement("p");
      p.className = "muted-note";
      p.textContent = "Nenhum arquivo .sql encontrado na pasta queries/.";
      el.containerQueriesLocais.append(p);
      return;
    }

    for (const [idx, item] of queries.entries()) {
      const card = document.createElement("div");
      card.className = "query-choice-card";

      const row = document.createElement("div");
      row.className = "query-choice-row";

      const idCheck = `query-local-${idx}`;
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.id = idCheck;
      checkbox.name = "queries_locais";
      checkbox.value = item.nome;
      checkbox.checked = true;
      checkbox.addEventListener("change", () => mostrarAlertaFormulario(""));

      const label = document.createElement("label");
      label.htmlFor = idCheck;
      label.textContent = item.nome;

      const tag = document.createElement("span");
      tag.className = "aba-tag";
      tag.textContent = `aba: ${item.aba_sugerida}`;

      row.append(checkbox, label, tag);

      const details = document.createElement("details");
      details.className = "query-sql-details";

      const summary = document.createElement("summary");
      summary.textContent = `Ver SQL de ${item.nome}`;

      const pre = document.createElement("pre");
      pre.className = "code-preview";
      pre.textContent = item.sql;

      details.append(summary, pre);
      card.append(row, details);
      el.containerQueriesLocais.append(card);
    }
  }

  function ativarContextoLocal() {
    if (!motorLocal) {
      el.dbTexto.textContent = "Erro ao conectar na API local";
      definirIndicadorConexao("erro");
      mostrarAlertaFormulario(
        "Não foi possível conectar ao servidor FastAPI. Execute python api.py para iniciar o backend."
      );
      return;
    }
    estado.modoExecucao = "navegador";
    definirIndicadorConexao("navegador");
    const dados = motorLocal.obterContextoLocal();
    estado.queriesDisponiveis = dados.queries_disponiveis || [];
    atualizarResumoBanco(dados.banco);
    renderizarQueriesLocais(estado.queriesDisponiveis);
    mostrarAlertaFormulario("");
  }

  async function carregarContextoInicial() {
    if (API_BASE === null) {
      ativarContextoLocal();
      return;
    }
    try {
      const resposta = await fetchComTimeout(
        `${API_BASE}/api/contexto`,
        { headers: { Accept: "application/json" } },
        1400
      );
      if (!resposta.ok) throw new Error("Falha ao consultar contexto da API.");
      const dados = await resposta.json();
      estado.modoExecucao = "api";
      definirIndicadorConexao("api");
      estado.queriesDisponiveis = dados.queries_disponiveis || [];
      atualizarResumoBanco(dados.banco);
      renderizarQueriesLocais(estado.queriesDisponiveis);
    } catch {
      ativarContextoLocal();
    }
  }

  /* ==========================================================================
     Upload e Fila de Arquivos .sql
     ========================================================================== */
  function adicionarArquivosNaFila(listaFileList) {
    const novos = Array.from(listaFileList || []);
    if (!novos.length) return;

    const invalidos = [];
    for (const arquivo of novos) {
      if (!arquivo.name.toLowerCase().endsWith(".sql")) {
        invalidos.push(arquivo.name);
        continue;
      }
      const jaExiste = estado.arquivosUpload.some(
        (atual) => atual.name === arquivo.name && atual.size === arquivo.size
      );
      if (!jaExiste) {
        estado.arquivosUpload.push(arquivo);
      }
    }

    el.inputArquivos.value = "";

    if (invalidos.length) {
      mostrarAlertaFormulario(
        `Apenas arquivos .sql são aceitos. Ignorados: ${invalidos.join(", ")}.`
      );
    } else {
      mostrarAlertaFormulario("");
    }

    renderizarFilaUploads();
  }

  function renderizarFilaUploads() {
    el.listaUploads.replaceChildren();
    el.contadorUploads.textContent = String(estado.arquivosUpload.length);

    if (!estado.arquivosUpload.length) {
      el.blocoFilaUploads.hidden = true;
      return;
    }

    el.blocoFilaUploads.hidden = false;

    estado.arquivosUpload.forEach((arquivo, indice) => {
      const li = document.createElement("li");
      li.className = "upload-item";

      const meta = document.createElement("div");
      meta.className = "upload-item-meta";

      const nome = document.createElement("span");
      nome.className = "upload-item-name";
      nome.textContent = arquivo.name;

      const stemAba = arquivo.name.replace(/\.sql$/i, "").slice(0, 31) || "consulta";
      const sub = document.createElement("span");
      sub.className = "upload-item-sub";
      sub.textContent = `${formatarBytes(arquivo.size)} → aba "${stemAba}"`;

      meta.append(nome, sub);

      const btnRemover = document.createElement("button");
      btnRemover.type = "button";
      btnRemover.className = "btn-icon-remove";
      btnRemover.setAttribute("aria-label", `Remover arquivo ${arquivo.name}`);
      btnRemover.textContent = "Remover";
      btnRemover.addEventListener("click", () => {
        estado.arquivosUpload.splice(indice, 1);
        renderizarFilaUploads();
        anunciarPolite(`Arquivo ${arquivo.name} removido da lista.`);
      });

      li.append(meta, btnRemover);
      el.listaUploads.append(li);
    });
  }

  /* ==========================================================================
     Validação do campo nome_saida
     ========================================================================== */
  let nomeSaidaEditado = false;

  function validarNomeSaida() {
    const valor = el.inputNomeSaida.value.trim();
    if (!valor) {
      const msg = "Informe um nome para a planilha de saída (ex.: vendas.xlsx).";
      el.inputNomeSaida.setCustomValidity(msg);
      el.inputNomeSaida.setAttribute("aria-invalid", "true");
      el.erroNomeSaida.textContent = msg;
      el.erroNomeSaida.hidden = false;
      return false;
    }
    el.inputNomeSaida.setCustomValidity("");
    el.inputNomeSaida.removeAttribute("aria-invalid");
    el.erroNomeSaida.textContent = "";
    el.erroNomeSaida.hidden = true;
    return true;
  }

  el.inputNomeSaida.addEventListener("input", () => {
    nomeSaidaEditado = true;
    if (el.inputNomeSaida.getAttribute("aria-invalid") === "true") {
      validarNomeSaida();
    }
  });

  el.inputNomeSaida.addEventListener("blur", () => {
    if (nomeSaidaEditado) {
      validarNomeSaida();
    }
  });

  /* ==========================================================================
     Tabs Acessíveis e Fallback de Scroller / FocusGroup
     ========================================================================== */
  function rolarAbaParaVisao(abaSelecionada) {
    try {
      abaSelecionada.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        container: "nearest",
      });
    } catch {
      abaSelecionada.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
  }

  function selecionarAba(idAba, moverFoco = false) {
    const abas = Array.from(el.listaAbas.querySelectorAll('[role="tab"]'));
    const paineis = Array.from(el.paineisAbas.querySelectorAll('[role="tabpanel"]'));

    const abaAlvo = abas.find((btn) => btn.id === idAba) || abas[0];
    if (!abaAlvo) return;

    for (const aba of abas) {
      const ativa = aba === abaAlvo;
      aba.setAttribute("aria-selected", String(ativa));
      aba.toggleAttribute("focusgroupstart", ativa);
      if (!suportaFocusGroupNativo) {
        aba.tabIndex = ativa ? 0 : -1;
      }
    }

    for (const painel of paineis) {
      const ativo = painel.getAttribute("aria-labelledby") === abaAlvo.id;
      if (ativo) {
        painel.removeAttribute("hidden");
      } else {
        painel.setAttribute("hidden", "until-found");
      }
    }

    rolarAbaParaVisao(abaAlvo);
    if (moverFoco) {
      abaAlvo.focus();
    }
  }

  function configurarFallbackScroller(scroller) {
    if (estado.observadorScroller) {
      estado.observadorScroller.disconnect();
      estado.observadorScroller = null;
    }
    scroller.classList.remove("more-start", "more-end");

    if (CSS.supports("animation-timeline", "scroll()")) return;
    if (scroller.children.length < 2) return;

    const primeiro = scroller.firstElementChild;
    const ultimo = scroller.lastElementChild;

    estado.observadorScroller = new IntersectionObserver(
      (entradas) => {
        for (const { target, intersectionRatio } of entradas) {
          if (target === primeiro) {
            scroller.classList.toggle("more-start", intersectionRatio < 1);
          }
          if (target === ultimo) {
            scroller.classList.toggle("more-end", intersectionRatio < 1);
          }
        }
      },
      { root: scroller, threshold: 1, rootMargin: "1px" }
    );

    estado.observadorScroller.observe(primeiro);
    estado.observadorScroller.observe(ultimo);
  }

  el.listaAbas.addEventListener("keydown", (evento) => {
    if (suportaFocusGroupNativo) return;

    const abas = Array.from(el.listaAbas.querySelectorAll('[role="tab"]'));
    if (!abas.length) return;

    const indiceAtual = abas.indexOf(document.activeElement);
    if (indiceAtual === -1) return;

    let proximoIndice = -1;
    if (evento.key === "ArrowRight") {
      proximoIndice = (indiceAtual + 1) % abas.length;
    } else if (evento.key === "ArrowLeft") {
      proximoIndice = (indiceAtual - 1 + abas.length) % abas.length;
    } else if (evento.key === "Home") {
      proximoIndice = 0;
    } else if (evento.key === "End") {
      proximoIndice = abas.length - 1;
    }

    if (proximoIndice !== -1) {
      evento.preventDefault();
      selecionarAba(abas[proximoIndice].id, true);
    }
  });

  el.listaAbas.addEventListener("focusin", (evento) => {
    const aba = evento.target.closest('[role="tab"]');
    if (aba && aba.getAttribute("aria-selected") !== "true") {
      selecionarAba(aba.id, false);
    }
  });

  /* ==========================================================================
     Construção Segura da Tabela Responsiva e Painéis de Pré-visualização
     ========================================================================== */
  function criarTabelaPrevia(dadosAba, indice) {
    const captionId = `legenda-tabela-${indice}`;

    const wrapper = document.createElement("div");
    wrapper.className = "table-wrapper";
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "region");
    wrapper.setAttribute("aria-labelledby", captionId);

    const tabela = document.createElement("table");
    tabela.className = "data-table";

    const caption = document.createElement("caption");
    caption.id = captionId;
    caption.textContent = `Aba "${dadosAba.aba}" — ${formatadorInteiro.format(dadosAba.linhas)} linha(s) e ${dadosAba.colunas.length} coluna(s)`;
    tabela.append(caption);

    dadosAba.colunas.forEach((col, colIdx) => {
      tabela.style.setProperty(`--label-${colIdx + 1}`, JSON.stringify(col));
    });

    const thead = document.createElement("thead");
    const trHead = document.createElement("tr");

    const colunasNumericas = dadosAba.colunas.map(
      (col) =>
        dadosAba.previa.length > 0 &&
        dadosAba.previa.every((linha) => linha[col] === null || typeof linha[col] === "number")
    );

    dadosAba.colunas.forEach((col, colIdx) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = col;
      if (colIdx > 0 && colunasNumericas[colIdx]) {
        th.classList.add("num-cell");
      }
      trHead.append(th);
    });
    thead.append(trHead);
    tabela.append(thead);

    const tbody = document.createElement("tbody");

    for (const registro of dadosAba.previa) {
      const tr = document.createElement("tr");

      dadosAba.colunas.forEach((col, colIdx) => {
        const celula = document.createElement(colIdx === 0 ? "th" : "td");
        if (colIdx === 0) {
          celula.scope = "row";
        }
        celula.dataset.label = col;

        const formatado = formatarValorCelula(registro[col]);
        if (colIdx > 0 && formatado.ehNumero) {
          celula.classList.add("num-cell");
        }

        if (formatado.ehNulo) {
          const spanNull = document.createElement("span");
          spanNull.className = "null-badge";
          spanNull.textContent = "NULL";
          celula.append(spanNull);
        } else {
          celula.textContent = formatado.texto;
        }

        tr.append(celula);
      });

      tbody.append(tr);
    }

    tabela.append(tbody);
    wrapper.append(tabela);
    return wrapper;
  }

  function renderizarResultados(dados) {
    el.estadoVazio.hidden = true;
    el.conteudoResultados.hidden = false;

    el.kpiArquivo.textContent = dados.arquivo_gerado || "Não gerado";
    el.kpiAbas.textContent = `${dados.total_abas_ok} / ${dados.total_arquivos}`;
    el.kpiLinhas.textContent = formatadorInteiro.format(dados.total_linhas || 0);

    if (dados.total_erros === 0) {
      el.kpiStatus.textContent = "Concluído sem erros";
    } else if (dados.total_abas_ok > 0) {
      el.kpiStatus.textContent = `Parcial (${dados.total_erros} erro(s))`;
    } else {
      el.kpiStatus.textContent = "Falha nas consultas";
    }

    if (dados.blob_url && dados.nome_arquivo) {
      el.linkDownloadXlsx.href = dados.blob_url;
      el.linkDownloadXlsx.setAttribute("download", dados.nome_arquivo);
      el.textoDownloadXlsx.textContent = `Baixar ${dados.nome_arquivo}`;
      el.linkDownloadXlsx.hidden = false;
    } else if (dados.download_url && dados.nome_arquivo) {
      const prefixo = API_BASE ?? "";
      el.linkDownloadXlsx.href = `${prefixo}${dados.download_url}?t=${Date.now()}`;
      el.linkDownloadXlsx.setAttribute("download", dados.nome_arquivo);
      el.textoDownloadXlsx.textContent = `Baixar ${dados.nome_arquivo}`;
      el.linkDownloadXlsx.hidden = false;
    } else {
      el.linkDownloadXlsx.hidden = true;
    }

    /* 1. Cartões de resumo por aba */
    el.gradeResumoAbas.replaceChildren();
    const abasOk = [];

    for (const item of dados.abas || []) {
      const card = document.createElement("div");
      card.className = `sheet-summary-card${item.status === "erro" ? " is-error" : ""}`;

      const topo = document.createElement("div");
      topo.className = "sheet-summary-top";

      const nomeAba = document.createElement("span");
      nomeAba.className = "sheet-name";
      nomeAba.textContent = item.aba;

      const pill = document.createElement("span");
      pill.className = `status-pill ${item.status}`;
      pill.textContent = item.status === "ok" ? "OK" : "ERRO";

      topo.append(nomeAba, pill);

      const meta = document.createElement("div");
      meta.className = "sheet-meta";
      if (item.status === "ok") {
        meta.textContent = `${formatadorInteiro.format(item.linhas)} linha(s) • ${item.colunas.length} coluna(s) • origem: ${item.arquivo_origem}`;
        abasOk.push(item);
      } else {
        meta.textContent = `Origem: ${item.arquivo_origem}`;
      }

      card.append(topo, meta);

      if (item.erro) {
        const msgErro = document.createElement("p");
        msgErro.className = "sheet-error-msg";
        msgErro.textContent = item.erro;
        card.append(msgErro);
      }

      el.gradeResumoAbas.append(card);
    }

    /* 2. Abas e painéis de pré-visualização */
    el.listaAbas.replaceChildren();
    el.paineisAbas.replaceChildren();

    if (!abasOk.length) {
      el.blocoPreviaAbas.hidden = true;
    } else {
      el.blocoPreviaAbas.hidden = false;

      abasOk.forEach((abaDados, idx) => {
        const idTab = `tab-planilha-${idx}`;
        const inicialAtiva = idx === 0;

        const btnTab = document.createElement("button");
        btnTab.type = "button";
        btnTab.id = idTab;
        btnTab.setAttribute("role", "tab");
        btnTab.setAttribute("aria-selected", String(inicialAtiva));
        if (inicialAtiva) {
          btnTab.setAttribute("focusgroupstart", "");
        }
        if (!suportaFocusGroupNativo) {
          btnTab.tabIndex = inicialAtiva ? 0 : -1;
        }

        const spanTitulo = document.createElement("span");
        spanTitulo.textContent = abaDados.aba;

        const spanBadge = document.createElement("span");
        spanBadge.className = "tab-count-badge";
        spanBadge.textContent = `${formatadorInteiro.format(abaDados.linhas)} lin.`;

        btnTab.append(spanTitulo, spanBadge);
        btnTab.addEventListener("click", () => selecionarAba(idTab, false));
        el.listaAbas.append(btnTab);

        const painel = document.createElement("div");
        painel.setAttribute("role", "tabpanel");
        painel.setAttribute("aria-labelledby", idTab);
        if (!inicialAtiva) {
          painel.setAttribute("hidden", "until-found");
        }
        painel.addEventListener("beforematch", () => selecionarAba(idTab, false));

        const inner = document.createElement("div");
        inner.className = "tabpanel-inner";

        const toolbar = document.createElement("div");
        toolbar.className = "panel-toolbar";

        const infoOrigem = document.createElement("span");
        infoOrigem.textContent = `Arquivo SQL: ${abaDados.arquivo_origem}`;

        const sqlDetails = document.createElement("details");
        sqlDetails.className = "query-sql-details";
        const sqlSummary = document.createElement("summary");
        sqlSummary.textContent = `Mostrar SQL da aba ${abaDados.aba}`;
        const sqlPre = document.createElement("pre");
        sqlPre.className = "code-preview";
        sqlPre.textContent = abaDados.sql;
        sqlDetails.append(sqlSummary, sqlPre);

        toolbar.append(infoOrigem, sqlDetails);
        inner.append(toolbar);

        if (abaDados.linhas === 0 || abaDados.colunas.length === 0) {
          const vazioMsg = document.createElement("p");
          vazioMsg.className = "muted-note";
          vazioMsg.textContent =
            "A consulta foi executada com sucesso, porém retornou 0 registros.";
          inner.append(vazioMsg);
        } else {
          inner.append(criarTabelaPrevia(abaDados, idx));
          if (abaDados.previa_truncada) {
            const notaTrunc = document.createElement("p");
            notaTrunc.className = "truncation-note";
            notaTrunc.textContent = `Exibindo as primeiras ${abaDados.previa.length} linhas na prévia em tela. Todas as ${formatadorInteiro.format(abaDados.linhas)} linhas foram gravadas no arquivo Excel.`;
            inner.append(notaTrunc);
          }
        }

        painel.append(inner);
        el.paineisAbas.append(painel);
      });

      configurarFallbackScroller(el.listaAbas);
    }

    /* 3. Contrato JSON */
    const resumoContrato = {
      modo_execucao: dados.modo || estado.modoExecucao,
      arquivo_gerado: dados.arquivo_gerado,
      download_url: dados.download_url || (dados.blob_url ? `blob:${dados.nome_arquivo}` : null),
      total_abas_ok: dados.total_abas_ok,
      total_linhas: dados.total_linhas,
      abas: (dados.abas || []).map((a) => ({
        aba: a.aba,
        arquivo_origem: a.arquivo_origem,
        linhas: a.linhas,
        colunas: a.colunas,
        status: a.status,
        ...(a.erro ? { erro: a.erro } : {}),
      })),
    };
    el.codigoJsonApi.textContent = JSON.stringify(resumoContrato, null, 2);
  }

  /* ==========================================================================
     Execução Local (Fallback sem FastAPI)
     ========================================================================== */
  async function executarGeracaoModoNavegador(queriesMarcadas, nomeSaida) {
    if (!motorLocal) {
      throw new Error("Motor local indisponível.");
    }
    const entradasSql = [];
    for (const nomeLocal of queriesMarcadas) {
      const encontrada = estado.queriesDisponiveis.find((q) => q.nome === nomeLocal);
      if (encontrada) {
        entradasSql.push([encontrada.nome, encontrada.sql]);
      }
    }
    for (const arq of estado.arquivosUpload) {
      const textoSql = await arq.text();
      entradasSql.push([arq.name, textoSql]);
    }

    const resultado = motorLocal.executarLoteLocal(entradasSql, nomeSaida);
    atualizarResumoBanco(motorLocal.obterContextoLocal().banco);

    limparUrlBlobAnterior();
    if (resultado.xlsx_bytes && resultado.nome_arquivo) {
      const blob = new Blob([resultado.xlsx_bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      estado.urlBlobAtual = URL.createObjectURL(blob);
      resultado.blob_url = estado.urlBlobAtual;
    }

    return resultado;
  }

  /* ==========================================================================
     Submissão do Formulário e Eventos de Interação
     ========================================================================== */
  el.inputArquivos.addEventListener("change", (e) => {
    adicionarArquivosNaFila(e.target.files);
  });

  for (const nomeEvento of ["dragenter", "dragover"]) {
    el.dropzone.addEventListener(nomeEvento, (e) => {
      e.preventDefault();
      el.dropzone.classList.add("drag-over");
    });
  }

  for (const nomeEvento of ["dragleave", "drop"]) {
    el.dropzone.addEventListener(nomeEvento, (e) => {
      e.preventDefault();
      el.dropzone.classList.remove("drag-over");
    });
  }

  el.dropzone.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) {
      adicionarArquivosNaFila(e.dataTransfer.files);
    }
  });

  el.btnLimparUploads.addEventListener("click", () => {
    estado.arquivosUpload = [];
    renderizarFilaUploads();
    anunciarPolite("Lista de arquivos enviados limpa.");
  });

  el.btnMarcarTodas.addEventListener("click", () => {
    for (const cb of el.containerQueriesLocais.querySelectorAll('input[type="checkbox"]')) {
      cb.checked = true;
    }
    mostrarAlertaFormulario("");
  });

  el.btnDesmarcarTodas.addEventListener("click", () => {
    for (const cb of el.containerQueriesLocais.querySelectorAll('input[type="checkbox"]')) {
      cb.checked = false;
    }
  });

  el.btnRestaurarBanco.addEventListener("click", async () => {
    el.btnRestaurarBanco.disabled = true;
    mostrarAlertaFormulario("");
    try {
      if (API_BASE !== null && estado.modoExecucao === "api") {
        const resp = await fetchComTimeout(
          `${API_BASE}/api/restaurar-banco`,
          { method: "POST" },
          2000
        );
        if (!resp.ok) throw new Error("Falha ao restaurar banco.");
        const dados = await resp.json();
        atualizarResumoBanco(dados.banco);
        anunciarPolite(dados.mensagem);
        return;
      }
      if (motorLocal) {
        const dados = motorLocal.restaurarBancoLocal();
        atualizarResumoBanco(dados.banco);
        anunciarPolite(dados.mensagem);
      }
    } catch {
      if (motorLocal) {
        estado.modoExecucao = "navegador";
        definirIndicadorConexao("navegador");
        const dados = motorLocal.restaurarBancoLocal();
        atualizarResumoBanco(dados.banco);
        anunciarPolite(dados.mensagem);
      } else {
        mostrarAlertaFormulario("Não foi possível restaurar o banco de teste.");
      }
    } finally {
      el.btnRestaurarBanco.disabled = false;
    }
  });

  el.form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mostrarAlertaFormulario("");

    if (!validarNomeSaida()) {
      el.inputNomeSaida.focus();
      return;
    }

    const queriesMarcadas = Array.from(
      el.containerQueriesLocais.querySelectorAll('input[type="checkbox"]:checked')
    ).map((cb) => cb.value);

    if (estado.arquivosUpload.length === 0 && queriesMarcadas.length === 0) {
      mostrarAlertaFormulario(
        "Selecione pelo menos uma consulta da pasta queries/ ou adicione um arquivo .sql para upload."
      );
      el.inputArquivos.focus();
      return;
    }

    const nomeSaida = el.inputNomeSaida.value.trim();

    el.btnExecutar.disabled = true;
    el.textoBtnExecutar.textContent = "Processando consultas…";
    el.barraProgressoWrap.hidden = false;

    try {
      if (API_BASE !== null && estado.modoExecucao === "api") {
        const formData = new FormData();
        formData.append("nome_saida", nomeSaida);
        for (const nomeLocal of queriesMarcadas) {
          formData.append("queries_locais", nomeLocal);
        }
        for (const arquivo of estado.arquivosUpload) {
          formData.append("arquivos", arquivo, arquivo.name);
        }

        try {
          const resposta = await fetch(`${API_BASE}/api/gerar-excel`, {
            method: "POST",
            headers: { Accept: "application/json" },
            body: formData,
          });

          const dados = await resposta.json();
          limparUrlBlobAnterior();

          if (!resposta.ok) {
            if (dados && Array.isArray(dados.abas)) {
              renderizarResultados(dados);
            }
            mostrarAlertaFormulario(
              dados?.detail || "Ocorreu um erro ao processar os arquivos SQL."
            );
            el.alertaForm.focus?.();
            return;
          }

          renderizarResultados(dados);
          anunciarPolite(
            `Planilha ${dados.nome_arquivo} gerada com ${dados.total_abas_ok} abas e ${dados.total_linhas} linhas.`
          );
          return;
        } catch {
          // Se a API caiu no meio da sessão, faz fallback transparente para o motor do navegador
          if (!motorLocal) throw new Error("Servidor FastAPI indisponível.");
          estado.modoExecucao = "navegador";
          definirIndicadorConexao("navegador");
        }
      }

      const dadosLocal = await executarGeracaoModoNavegador(queriesMarcadas, nomeSaida);
      renderizarResultados(dadosLocal);

      if (dadosLocal.total_abas_ok === 0) {
        mostrarAlertaFormulario(
          "Nenhuma aba pôde ser gerada porque todas as consultas retornaram erro."
        );
        return;
      }

      anunciarPolite(
        `Planilha ${dadosLocal.nome_arquivo} gerada com ${dadosLocal.total_abas_ok} abas e ${dadosLocal.total_linhas} linhas.`
      );
    } catch {
      mostrarAlertaFormulario(
        "Não foi possível processar os arquivos SQL. Verifique a sintaxe das consultas."
      );
    } finally {
      el.btnExecutar.disabled = false;
      el.textoBtnExecutar.textContent = "Executar SQL e Gerar Excel";
      el.barraProgressoWrap.hidden = true;
    }
  });

  carregarContextoInicial();
})();
