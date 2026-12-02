(function () {
  'use strict';
  var C = window.CONFIG;
  var $ = function (id) { return document.getElementById(id); };
  var estado = { token: null, limite: 0, desvio: 0, caso: null, saidas: 0, encerrado: false, sujo: false, ip: '?', aparelho: '?' };

  function chamar(pedido) {
    pedido.ip = estado.ip; pedido.aparelho = estado.aparelho; pedido.navegador = navigator.userAgent;
    return fetch(C.servidor, { method: 'POST', body: JSON.stringify(pedido), redirect: 'follow' })
      .then(function (r) { return r.json(); });
  }

  function aparelho() {
    try {
      var a = localStorage.getItem('of1t-aparelho');
      if (!a) { a = 'ap-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('of1t-aparelho', a); }
      return a;
    } catch (e) { return 'sem-armazenamento'; }
  }

  function descobrirIp() {
    var ctrl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 4000);
    return fetch('https://api.ipify.org?format=json', ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { return r.json(); })
      .then(function (j) { estado.ip = j.ip || '?'; })
      .catch(function () { estado.ip = 'indisponível'; })
      .then(function () { clearTimeout(t); });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  function montarCaso(c, intro) {
    var h = '<div class="intro">' + esc(intro) + '</div>';
    h += '<div class="ident">' + esc(c.veiculo) + ' · ' + esc(c.data) + ' · ' + esc(c.pagina) + ' · ' + esc(c.editoria) + '</div>';
    h += '<h2 class="titulo">' + esc(c.titulo) + '</h2>';
    h += '<p class="linha-fina">' + esc(c.linha_fina) + '</p>';
    h += '<p class="autoria">Autoria: ' + esc(c.autoria) + '</p>';
    c.ficha.forEach(function (sec) {
      h += '<h3>' + esc(sec[0]) + '</h3><ul>';
      sec[1].forEach(function (it) { h += '<li>' + esc(it) + '</li>'; });
      h += '</ul>';
    });
    $('caso').innerHTML = h;
    var f = '';
    c.perguntas.forEach(function (p, i) {
      f += '<div class="pergunta"><div class="bloco">' + esc(p.bloco) + '</div><p>' + (i + 1) + '. ' + esc(p.texto) + '</p>' +
           '<textarea id="r-' + p.id + '" data-id="' + p.id + '" spellcheck="true"></textarea></div>';
    });
    $('form-respostas').innerHTML = f;
    Array.prototype.forEach.call(document.querySelectorAll('textarea'), function (t) {
      t.addEventListener('input', function () { estado.sujo = true; guardarLocal(); });
    });
  }

  function respostas() {
    var r = {};
    Array.prototype.forEach.call(document.querySelectorAll('textarea'), function (t) { r[t.getAttribute('data-id')] = t.value; });
    return r;
  }

  function guardarLocal() {
    try { localStorage.setItem('of1t-rascunho-' + estado.token, JSON.stringify(respostas())); } catch (e) {}
  }

  function preencher(r) {
    var local = null;
    try { local = JSON.parse(localStorage.getItem('of1t-rascunho-' + estado.token) || 'null'); } catch (e) {}
    Object.keys(r || {}).forEach(function (k) { var t = $('r-' + k); if (t) t.value = r[k]; });
    if (local) Object.keys(local).forEach(function (k) {
      var t = $('r-' + k);
      if (t && (local[k] || '').length > (t.value || '').length) { t.value = local[k]; estado.sujo = true; }
    });
  }

  function agoraServidor() { return Date.now() + estado.desvio; }

  function hora(ms) { return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }

  function tique() {
    if (estado.encerrado) return;
    var resta = estado.limite - agoraServidor();
    if (resta <= 0) { $('relogio').textContent = '00:00'; entregar('tempo'); return; }
    var s = Math.floor(resta / 1000);
    var m = Math.floor(s / 60);
    $('relogio').textContent = (m < 10 ? '0' : '') + m + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
    $('barra').classList.toggle('alerta', resta < 5 * 60000);
  }

  function salvar() {
    if (estado.encerrado || !estado.sujo) return Promise.resolve();
    var enviado = respostas();
    return chamar({ acao: 'salvar', token: estado.token, respostas: enviado, saidas: estado.saidas })
      .then(function (j) {
        if (j.ok) { estado.sujo = false; $('b-salvo').textContent = 'salvo às ' + hora(Date.now()); }
        else { $('b-salvo').textContent = j.erro || 'falha ao salvar'; if (j.status && j.status !== 'em andamento') encerrar(j.erro); }
      })
      .catch(function () { $('b-salvo').textContent = 'sem conexão; o rascunho fica neste aparelho e será enviado'; });
  }

  function encerrar(texto) {
    estado.encerrado = true;
    $('tela-atividade').hidden = true;
    $('tela-fim').hidden = false;
    $('fim-texto').textContent = texto;
    window.scrollTo(0, 0);
  }

  var entregando = false;
  function entregar(motivo) {
    if (entregando || estado.encerrado) return;
    entregando = true;
    $('btn-entregar').disabled = true;
    var tentar = function (n) {
      return chamar({ acao: 'entregar', token: estado.token, respostas: respostas(), saidas: estado.saidas, motivo: motivo })
        .then(function (j) {
          if (j.ok) encerrar(motivo === 'tempo' ? 'O tempo acabou e suas respostas foram entregues às ' + hora(Date.now()) + '.' : 'Suas respostas foram entregues às ' + hora(Date.now()) + '.');
          else encerrar(j.erro || 'A atividade foi encerrada.');
        })
        .catch(function () {
          if (n < 5) return new Promise(function (ok) { setTimeout(ok, 4000); }).then(function () { return tentar(n + 1); });
          entregando = false; $('btn-entregar').disabled = false;
          alert('Não consegui falar com o servidor. Verifique a conexão e clique em "Entregar agora" de novo. Suas respostas continuam neste aparelho.');
        });
    };
    tentar(0);
  }

  function iniciar(ev) {
    ev.preventDefault();
    var nome = $('nome').value.trim();
    if (!$('li').checked) return;
    if (!confirm('Ao confirmar, o cronômetro começa e não para. Não há recomeço. Começar agora?')) return;
    $('btn-comecar').disabled = true;
    $('msg-entrada').textContent = 'Conectando...';
    chamar({ acao: 'iniciar', nome: nome }).then(function (j) {
      if (!j.ok) { $('msg-entrada').textContent = j.erro; $('btn-comecar').disabled = false; return; }
      estado.token = j.token; estado.limite = j.limite; estado.desvio = j.agora - Date.now(); estado.caso = j.caso;
      try { localStorage.setItem('of1t-ultimo-nome', nome); } catch (e) {}
      $('tela-entrada').hidden = true; $('tela-atividade').hidden = false;
      $('b-nome').textContent = j.nome;
      $('aviso-retomada').hidden = !j.retomada;
      montarCaso(j.caso, j.intro || window.INTRO || '');
      preencher(j.respostas);
      tique(); setInterval(tique, 1000); setInterval(salvar, 30000);
      window.scrollTo(0, 0);
    }).catch(function () {
      $('msg-entrada').textContent = 'Não consegui falar com o servidor. Verifique a conexão e tente de novo.';
      $('btn-comecar').disabled = false;
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && estado.token && !estado.encerrado) { estado.saidas++; estado.sujo = true; salvar(); }
  });
  window.addEventListener('beforeunload', function (e) {
    if (estado.token && !estado.encerrado) { guardarLocal(); e.preventDefault(); e.returnValue = ''; }
  });

  estado.aparelho = aparelho();
  descobrirIp();
  $('r-min').textContent = C.minutos;
  $('prazo').textContent = 'Prazo para começar: até ' + new Date(C.fecha).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) + ' (horário de Brasília). Quem começar perto do prazo tem os ' + C.minutos + ' minutos completos.';
  try { var u = localStorage.getItem('of1t-ultimo-nome'); if (u) $('nome').value = u; } catch (e) {}
  $('form-entrada').addEventListener('submit', iniciar);
  $('btn-entregar').addEventListener('click', function () {
    if (confirm('Entregar agora? Depois de entregue, não reabre.')) { salvar().then(function () { entregar('aluno'); }); }
  });
})();
