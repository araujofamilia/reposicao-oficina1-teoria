/**
 * Reposição da Oficina 1 (teorias em disputa) · Teoria do Jornalismo · PUC-Campinas · 2026/2
 * Prof. Artur Araujo
 *
 * Servidor da atividade (Google Apps Script, publicado como app da Web).
 * O banco de casos e a lista de quem deve a atividade NÃO ficam no GitHub:
 * ficam num arquivo JSON privado no Drive do professor (CASOS_FILE_ID).
 *
 * Regras que o servidor garante:
 *  - quem deve a atividade se identifica pelo nome completo; a sessão fica travada no servidor;
 *  - o cronômetro corre no servidor a partir do clique em "Começar" e não para;
 *  - não há recomeço: voltar com o mesmo nome retoma o mesmo caso, com o tempo que restar;
 *  - entregue (ou esgotado o tempo), não reabre;
 *  - cada acesso grava horário, IP (informado pelo navegador), aparelho e navegador;
 *  - quem não está na lista pode fazer a atividade, mas nada é gravado.
 *
 * Instalação: abrir script.google.com, colar este arquivo, rodar criarTudo() uma vez,
 * autorizar, e publicar como app da Web (executar como: eu; acesso: qualquer pessoa).
 */

var CASOS_FILE_ID = '1NfI882J-k5SGJVA7n0cM93FGxg7SpYTG';
var EMAIL_PROFESSOR = 'araujofamilia@gmail.com';
var EMAIL_COPIA = 'artur.araujo@puc-campinas.edu.br,artur.araujo@campinas.sp.gov.br';
var FOLGA_ENTREGA_MS = 2 * 60 * 1000;   // tolerância de rede depois do fim do tempo
var CABECALHO = ['token', 'nome', 'nome_digitado', 'caso', 'inicio', 'limite', 'status',
                 'ip_inicio', 'aparelho_inicio', 'navegador', 'acessos', 'saidas_da_pagina',
                 'ultimo_salvamento', 'entregue_em', 'respostas_json'];

/* ---------------- núcleo (sem dependência do Google; testável no Node) ---------------- */

function normalizarNome_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Acha o nome autorizado que corresponde ao digitado (aceita faltar um sobrenome do meio). */
function casarNome_(digitado, autorizados) {
  var d = normalizarNome_(digitado).split(' ').filter(function (t) { return t.length > 2; });
  if (d.length < 2) return null;
  for (var i = 0; i < autorizados.length; i++) {
    var a = normalizarNome_(autorizados[i]).split(' ').filter(function (t) { return t.length > 2; });
    if (d[0] !== a[0]) continue;
    var todos = d.every(function (t) { return a.indexOf(t) >= 0; });
    if (todos && d.length >= Math.min(3, a.length)) return autorizados[i];
    if (todos) return { incompleto: autorizados[i] };   // parte do nome de quem deve a atividade
  }
  return null;
}

function casoPublico_(c) {
  var p = JSON.parse(JSON.stringify(c));
  delete p.gabarito;
  return p;
}

function escolherCaso_(banco, usados, aleatorio) {
  var contagem = {};
  banco.casos.forEach(function (c) { contagem[c.id] = 0; });
  usados.forEach(function (id) { if (id in contagem) contagem[id]++; });
  var menor = Math.min.apply(null, banco.casos.map(function (c) { return contagem[c.id]; }));
  var candidatos = banco.casos.filter(function (c) { return contagem[c.id] === menor; });
  return candidatos[Math.floor(aleatorio() * candidatos.length)];
}

function minutosDe_(banco, nome) {
  var extra = (banco.tempo_extra || {})[nome] || 0;   // porcentagem, ex.: 25
  return Math.round(banco.atividade.minutos * (1 + extra / 100));
}

/**
 * Processa um pedido. store: {sessoes(), achar(nome), criar(obj), atualizar(token, campos), registrarEntrega(sessao)}
 * agora: ms; aleatorio: função 0..1; gerarToken: função.
 */
function processar_(pedido, banco, store, agora, aleatorio, gerarToken) {
  var r = processarNucleo_(pedido, banco, store, agora, aleatorio, gerarToken);
  if (pedido.acao === 'iniciar' && r.ok) r.intro = banco.atividade.intro;
  return r;
}

function processarNucleo_(pedido, banco, store, agora, aleatorio, gerarToken) {
  var at = banco.atividade;
  var acao = pedido.acao;
  if (acao === 'info') {
    return { ok: true, agora: agora, atividade: { nome: at.nome, valor: at.valor, minutos: at.minutos,
             abre: at.abre, fecha: at.fecha, intro: at.intro } };
  }
  encerrarVencidas_(store, agora);
  var acesso = [new Date(agora).toISOString(), pedido.ip || '?', pedido.aparelho || '?'].join(' | ');

  if (acao === 'iniciar') {
    var abre = Date.parse(at.abre), fecha = Date.parse(at.fecha);
    if (agora < abre) return { ok: false, erro: 'A atividade ainda não abriu.' };
    if (agora > fecha) return { ok: false, erro: 'O prazo da atividade terminou.' };
    var digitado = String(pedido.nome || '').trim();
    if (normalizarNome_(digitado).split(' ').length < 2) return { ok: false, erro: 'Escreva o seu nome completo.' };
    var nome = casarNome_(digitado, banco.autorizados);
    if (nome && nome.incompleto) return { ok: false, erro: 'Escreva o nome completo, como está na lista de chamada (com todos os sobrenomes).' };

    if (!nome) { // fora da lista: faz, mas nada é gravado
      var c0 = banco.casos[Math.floor(aleatorio() * banco.casos.length)];
      var min0 = at.minutos;
      return { ok: true, token: 'livre-' + gerarToken(), nome: digitado, caso: casoPublico_(c0),
               inicio: agora, limite: agora + min0 * 60000, agora: agora, respostas: {}, retomada: false };
    }

    var s = store.achar(nome);
    if (s) {
      if (s.status !== 'em andamento') {
        return { ok: false, erro: 'Esta atividade já foi encerrada para ' + nome + ' (' + s.status + '). Não é possível recomeçar.' };
      }
      store.atualizar(s.token, { acessos: (s.acessos ? s.acessos + '\n' : '') + acesso + ' (retomada)' });
      var cs = banco.casos.filter(function (c) { return c.id === s.caso; })[0];
      return { ok: true, token: s.token, nome: nome, caso: casoPublico_(cs), inicio: s.inicio, limite: s.limite,
               agora: agora, respostas: JSON.parse(s.respostas_json || '{}'), retomada: true };
    }
    var usados = store.sessoes().map(function (x) { return x.caso; });
    var caso = escolherCaso_(banco, usados, aleatorio);
    var minutos = minutosDe_(banco, nome);
    var nova = { token: gerarToken(), nome: nome, nome_digitado: digitado, caso: caso.id, inicio: agora,
                 limite: agora + minutos * 60000, status: 'em andamento', ip_inicio: pedido.ip || '?',
                 aparelho_inicio: pedido.aparelho || '?', navegador: String(pedido.navegador || '').slice(0, 300),
                 acessos: acesso + ' (início)', saidas_da_pagina: 0, ultimo_salvamento: '', entregue_em: '',
                 respostas_json: '{}' };
    store.criar(nova);
    return { ok: true, token: nova.token, nome: nome, caso: casoPublico_(caso), inicio: nova.inicio,
             limite: nova.limite, agora: agora, respostas: {}, retomada: false };
  }

  if (acao === 'salvar' || acao === 'entregar') {
    var token = String(pedido.token || '');
    if (token.indexOf('livre-') === 0) return { ok: true, agora: agora, status: acao === 'entregar' ? 'entregue' : 'salvo' };
    var se = store.sessoes().filter(function (x) { return x.token === token; })[0];
    if (!se) return { ok: false, erro: 'Sessão não encontrada.' };
    var respostas = JSON.stringify(pedido.respostas || {}).slice(0, 45000);
    var saidas = Math.max(Number(se.saidas_da_pagina) || 0, Number(pedido.saidas) || 0);
    if (se.status !== 'em andamento') return { ok: false, erro: 'A atividade já foi encerrada (' + se.status + ').', status: se.status };
    var dentro = agora <= se.limite + FOLGA_ENTREGA_MS;
    if (acao === 'salvar') {
      if (!dentro) return { ok: false, erro: 'O tempo acabou.', status: se.status };
      store.atualizar(token, { respostas_json: respostas, ultimo_salvamento: new Date(agora).toISOString(), saidas_da_pagina: saidas });
      return { ok: true, agora: agora, status: 'salvo' };
    }
    var status = dentro ? 'entregue' : 'entregue fora do tempo';
    if (pedido.motivo === 'tempo') status = dentro ? 'entregue pelo fim do tempo' : status;
    var campos = { status: status, entregue_em: new Date(agora).toISOString(), saidas_da_pagina: saidas,
                   acessos: (se.acessos ? se.acessos + '\n' : '') + acesso + ' (entrega)' };
    if (dentro) campos.respostas_json = respostas;   // fora do tempo vale o último salvamento
    store.atualizar(token, campos);
    var final = store.sessoes().filter(function (x) { return x.token === token; })[0];
    store.registrarEntrega(final, banco);
    return { ok: true, agora: agora, status: status };
  }
  return { ok: false, erro: 'Ação desconhecida.' };
}

function encerrarVencidas_(store, agora) {
  store.sessoes().forEach(function (s) {
    if (s.status === 'em andamento' && agora > s.limite + FOLGA_ENTREGA_MS) {
      store.atualizar(s.token, { status: 'encerrada pelo tempo (vale o último salvamento)', entregue_em: new Date(agora).toISOString() });
      var f = store.sessoes().filter(function (x) { return x.token === s.token; })[0];
      store.registrarEntrega(f, null);
    }
  });
}

/* ---------------- camada do Google ---------------- */

function lerBanco_() {
  var txt = DriveApp.getFileById(CASOS_FILE_ID).getBlob().getDataAsString('UTF-8');
  return JSON.parse(txt);
}

function planilha_() {
  var id = PropertiesService.getScriptProperties().getProperty('PLANILHA_ID');
  return SpreadsheetApp.openById(id);
}

function storeGoogle_() {
  var ss = planilha_();
  var aba = ss.getSheetByName('Sessões');
  var cache = null;
  function ler() {
    if (cache) return cache;
    var v = aba.getDataRange().getValues();
    var cab = v[0];
    cache = v.slice(1).map(function (linha, i) {
      var o = { _linha: i + 2 };
      cab.forEach(function (k, j) { o[k] = linha[j]; });
      o.inicio = Number(o.inicio); o.limite = Number(o.limite);
      return o;
    });
    return cache;
  }
  return {
    sessoes: ler,
    achar: function (nome) { return ler().filter(function (s) { return s.nome === nome; })[0] || null; },
    criar: function (o) {
      aba.appendRow(CABECALHO.map(function (k) { return o[k] === undefined ? '' : o[k]; }));
      cache = null;
    },
    atualizar: function (token, campos) {
      var s = ler().filter(function (x) { return x.token === token; })[0];
      Object.keys(campos).forEach(function (k) {
        var col = CABECALHO.indexOf(k) + 1;
        if (col > 0) aba.getRange(s._linha, col).setValue(campos[k]);
      });
      cache = null;
    },
    registrarEntrega: function (s, banco) {
      banco = banco || lerBanco_();
      var caso = banco.casos.filter(function (c) { return c.id === s.caso; })[0];
      var resp = JSON.parse(s.respostas_json || '{}');
      var ab = ss.getSheetByName('Respostas');
      var linha = [new Date(), s.nome, s.caso, s.status, new Date(Number(s.inicio)), s.entregue_em, s.ip_inicio, s.saidas_da_pagina];
      caso.perguntas.forEach(function (p) { linha.push(resp[p.id] || ''); });
      ab.appendRow(linha);
      try {
        var corpo = 'Entrega da reposição da Oficina 1 (Teoria do Jornalismo)\n\nAluna/o: ' + s.nome + '\nCaso: ' + caso.titulo + ' (' + caso.veiculo + ')\nTeoria obrigatória: ' + caso.teoria + '\nStatus: ' + s.status +
          '\nInício: ' + new Date(Number(s.inicio)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) +
          '\nIP no início: ' + s.ip_inicio + '\nSaídas da página: ' + s.saidas_da_pagina + '\n\n';
        caso.perguntas.forEach(function (p, i) { corpo += (i + 1) + '. ' + p.texto + '\n' + (resp[p.id] || '(em branco)') + '\n\n'; });
        corpo += 'Gabarito de referência (só para o professor):\n' + (caso.gabarito || '') + '\n\nPlanilha: ' + ss.getUrl();
        MailApp.sendEmail({ to: EMAIL_PROFESSOR, cc: EMAIL_COPIA, subject: 'Reposição Oficina 1 (Teoria): ' + s.nome + ' (' + s.status + ')', body: corpo });
      } catch (e) { /* o registro na planilha já está feito */ }
    }
  };
}

function resposta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  return doPost({ postData: { contents: JSON.stringify({ acao: (e && e.parameter && e.parameter.acao) || 'info' }) } });
}

function doPost(e) {
  var trava = LockService.getScriptLock();
  try {
    trava.waitLock(20000);
    var pedido = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var banco = lerBanco_();
    var store = pedido.acao === 'info' ? null : storeGoogle_();
    var r = processar_(pedido, banco, store, Date.now(), Math.random, function () { return Utilities.getUuid(); });
    return resposta_(r);
  } catch (err) {
    return resposta_({ ok: false, erro: 'Falha no servidor: ' + err });
  } finally {
    try { trava.releaseLock(); } catch (e2) {}
  }
}

/** Rodar uma vez: cria a planilha de respostas e confere o banco de casos. */
function criarTudo() {
  var banco = lerBanco_();
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PLANILHA_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Reposição Oficina 1 · Teoria do Jornalismo 2026-2 · respostas');
  props.setProperty('PLANILHA_ID', ss.getId());
  var a = ss.getSheetByName('Sessões') || ss.insertSheet('Sessões');
  if (a.getLastRow() === 0) a.appendRow(CABECALHO);
  var r = ss.getSheetByName('Respostas') || ss.insertSheet('Respostas');
  var cabR = ['registrado_em', 'nome', 'caso', 'status', 'inicio', 'entregue_em', 'ip_inicio', 'saidas_da_pagina',
              'p1 teoria do caso', 'p2 segunda teoria', 'p3 limite da teoria', 'p4 pergunta do caso', 'p5 juízo comparativo'];
  r.getRange(1, 1, 1, cabR.length).setValues([cabR]);
  var padrao = ss.getSheetByName('Página1') || ss.getSheetByName('Sheet1');
  if (padrao && ss.getSheets().length > 2) ss.deleteSheet(padrao);
  Logger.log('Planilha: ' + ss.getUrl() + ' | casos: ' + banco.casos.length + ' | autorizados: ' + banco.autorizados.join(', '));
}
