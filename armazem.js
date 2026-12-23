// Armazém: endereço das peças (28 piques: ruas 0 a 6, apartamentos 1 a 4) e separação com rota.
// Usa o login, a leitura e o Concluir do coletor (index.html). Códigos de peça e de pique são texto, com os zeros do início.
window.montarArmazem = function (C) {
  const API = 'https://n8n.54-207-61-229.sslip.io/webhook/wms-armazem-api';
  const $ = id => document.getElementById(id), { esc, norm, guarda } = C;
  const PG = 'PG', CORRIGE = 'Só o Marcondes ou o usuário estoque pode fazer isso.';
  const ehPique = c => /^\d{4}$/.test(c) && Number(c) >= 1 && Number(c) <= 28;
  const codPique = (r, a) => String(r * 4 + a).padStart(4, '0');
  const nomePique = c => c === PG ? 'Para guardar' : ehPique(c) ? `R${Math.floor((c - 1) / 4)}-AP${(c - 1) % 4 + 1}` : 'Sem endereço';
  const novaChave = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  let eu = null, vista = null, rota = null, trabalhando = false;
  $('tSep').insertAdjacentHTML('afterend', '<section class="tela" id="tArm"><div id="aMsg"></div><div id="aCorpo"></div></section><section class="tela" id="tRota"><div id="rCorpo"></div></section>');
  document.body.insertAdjacentHTML('beforeend', '<nav id="abas" hidden><button data-aba="sep" class="on">Separar</button><button data-aba="arm">Armazém</button></nav>');
  const ligada = id => $(id).classList.contains('on');
  const msg = (t, tipo) => C.msg('aMsg', t, tipo);

  async function api(acao, dados = {}, ms = 25000) {
    const s = C.sessao(); if (!s) throw new Error('Entre de novo.');
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(ms), body: JSON.stringify({ acao, nome: s.nome, pin: s.pin, ...dados }) });
    const j = await r.json().catch(() => null);
    if (!j || !('ok' in j)) throw new Error('O armazém não respondeu.');
    return j;
  }
  // chama, mostra o erro na tela e devolve null quando não deu
  async function pede(acao, dados) {
    if (trabalhando) return null;
    trabalhando = true;
    try { const j = await api(acao, dados); if (!j.ok) { C.som('erro'); msg(j.erro); return null; } return j; }
    catch (e) { C.som('erro'); msg('Sem conexão com o armazém. Tente de novo.'); return null; }
    finally { trabalhando = false; }
  }

  // ---------- fotos e nomes ----------
  const prods = {}; // codigo -> { modelo, cor, tamanho, foto, t }; a foto do Bling vence, então vale 25 min
  function daDescricao(d) {
    const pega = n => ((String(d || '').match(new RegExp(n + '\\s*:\\s*([^;)]+)', 'i')) || [])[1] || '').trim();
    return { modelo: String(d || '').replace(/\s*(cor|tamanho)\s*:.*$/i, '').replace(/\s+OF:\S+/, '').trim(), cor: pega('cor'), tamanho: pega('tamanho'), foto: '' };
  }
  const prod = (codigo, desc) => prods[codigo] || daDescricao(desc);
  async function buscarFotos(codigos, pronto) {
    const falta = [...new Set(codigos)].filter(c => c && !(prods[c] && Date.now() - prods[c].t < 25 * 60e3)).slice(0, 40);
    if (!falta.length) return;
    try { const j = await api('produtos', { codigos: falta }); for (const p of j.produtos || []) prods[p.codigo] = { ...p, t: Date.now() }; if ((j.produtos || []).length) pronto(); } catch (e) {}
  }
  const foto = p => `<div class="a-foto">${p.foto ? `<img src="${esc(p.foto)}" alt="">` : 'sem foto'}</div>`;
  const corTam = p => [p.cor, p.tamanho && 'tamanho ' + p.tamanho].filter(Boolean).join(', ');
  document.addEventListener('error', e => { if (e.target.matches && e.target.matches('.a-foto img')) e.target.parentNode.textContent = 'sem foto'; }, true);

  // ---------- baixas: ficam no celular até o servidor confirmar ----------
  let fila = guarda.get('baixas', []), fechar = guarda.get('fechar', []), enviando = null;
  const salvaFila = () => { guarda.set('baixas', fila); guarda.set('fechar', fechar); };
  function baixar(p, quantidade) {
    fila.push({ chave: novaChave(), codigo: p.codigo, descricao: p.descricao, pique: p.pique, quantidade, parada: p.chave, lista: rota.lista, pedidoId: rota.pedidoId, numero: String(rota.numero), tipo: rota.saida ? 'saida' : 'baixa' });
    salvaFila(); enviarFila();
  }
  function enviarFila() {
    if (enviando) return enviando;
    if (!(fila.length + fechar.length) || !C.sessao() || !eu) return Promise.resolve(!(fila.length + fechar.length));
    enviando = (async () => {
      try {
        while (fila.length) {
          const lote = fila.slice(0, 50), j = await api('baixa', { baixas: lote });
          if (!j.ok) return false;
          const foram = new Set(lote.map(x => x.chave)); fila = fila.filter(x => !foram.has(x.chave)); salvaFila();
        }
        // o fim do pedido só vai depois de todas as baixas dele
        while (fechar.length) { const j = await api('fechar', fechar[0]); if (!j.ok) return false; fechar.shift(); salvaFila(); }
        return true;
      } catch (e) { return false; }
    })().finally(() => { enviando = null; });
    return enviando;
  }
  setInterval(enviarFila, 4000);

  // ---------- parada por parada ----------
  const resto = p => p.quantidade - p.feito;
  const parada = () => rota && rota.paradas.find(p => !p.faltou && resto(p) > 0);
  function aviso(de, p) {
    if (!p.pique) return 'Peça sem endereço: procure e bipe';
    if (!de || !de.pique) return `Vá para a Rua ${p.rua}, apartamento ${p.ap}`;
    if (de.pique === p.pique) return 'Mesmo apartamento, outra peça';
    if (de.rua === p.rua) return `Continue na Rua ${p.rua}, vá ao apartamento ${p.ap}`;
    return `Vá para a Rua ${p.rua}`;
  }
  async function pedirRota(acao, dados) {
    let j;
    for (let i = 0; i < 4; i++) {
      const lista = novaChave();
      j = await api(acao, { ...dados, lista }, 15000);
      if (j.ok) return { lista, numero: j.numero, cliente: j.cliente, ja: j.ja || {}, pedidoId: dados.pedidoId, paradas: j.paradas.map(p => ({ ...p, feito: 0 })), ultimos: [] };
      if (!j.conflito) break;
    }
    throw new Error(j.erro);
  }
  // Varejo: chamada depois de "pegar" o pedido. Se algo falhar, devolve false e abre a tela de sempre.
  async function abrirRota() {
    rota = null;
    if (!eu || !eu.rota) return false;
    const p = C.atual(), bip = C.bip();
    try {
      if (!await enviarFila()) return false;
      const bipados = {}; for (const i of p.itens) bipados[i.codigo] = bip[norm(i.codigo)] || 0;
      rota = await pedirRota('rota', { pedidoId: p.id, numero: String(p.numero), itens: p.itens, bipados });
    } catch (e) { rota = null; return false; }
    const pr = C.precisa();
    for (const [c, q] of Object.entries(rota.ja)) { const k = norm(c); if (k in pr) bip[k] = Math.min(pr[k], Math.max(bip[k] || 0, q)); }
    C.salvarBip();
    rota.levou = Object.values(rota.ja).reduce((a, q) => a + Math.max(0, q), 0);
    mostrarRota(null);
    if (!parada()) fimDasParadas();
    return true;
  }
  function mostrarRota(de) {
    const p = parada(); if (!p) return;
    rota.aviso = aviso(de, p);
    C.cabec((rota.saida ? 'Saída #' : 'Pedido #') + rota.numero, C.sessao().nome);
    C.tela('tRota'); desenharRota();
    buscarFotos(rota.paradas.map(x => x.codigo), () => ligada('tRota') && desenharRota());
  }
  function desenharRota() {
    const p = parada(); if (!p) return;
    const pd = prod(p.codigo, p.descricao), n = rota.paradas.indexOf(p) + 1, tot = rota.paradas.reduce((a, x) => a + x.quantidade, 0), feito = rota.paradas.reduce((a, x) => a + x.feito, 0);
    const atual = C.atual();
    $('rCorpo').innerHTML = `
      ${!rota.saida && atual && atual.aviso ? `<div class="msg info">Atenção: ${esc(atual.aviso)}.</div>` : ''}
      ${rota.levou ? `<div class="msg info">${plural(rota.levou, 'peça deste pedido já foi retirada', 'peças deste pedido já foram retiradas')}.</div>` : ''}
      <div class="r-aviso${p.pique ? '' : ' sem'}" aria-live="polite">${esc(rota.aviso)}</div>
      ${p.pique ? `<div class="r-local"><div><small>Rua</small><b>${p.rua}</b></div><div><small>Apartamento</small><b>${p.ap}</b></div></div>` : ''}
      <div class="r-peca">${foto(pd)}<div><div class="m">${esc(pd.modelo || p.descricao)}</div>
        <div class="t"><small>Cor</small>${esc(pd.cor || '-')}</div><div class="t"><small>Tamanho</small>${esc(pd.tamanho || '-')}</div>
        <div class="r-conta">${p.feito} de ${p.quantidade}</div><div class="k">${esc(p.codigo)}</div></div></div>
      <div class="prog" style="margin-top:14px"><i style="width:${tot ? feito / tot * 100 : 0}%"></i></div>
      <div style="color:var(--sub);font-size:14px;margin-top:-8px">Parada ${n} de ${rota.paradas.length} · ${esc(rota.cliente || (atual && atual.cliente) || '')}</div>
      <div class="r-bts"><button class="sec" data-r="desfazer"${rota.ultimos.length ? '' : ' disabled'}>Desfazer último bip</button><button class="perigo" data-r="falta">Não achei a peça</button>
        ${rota.saida ? '' : '<button class="sec" data-r="todas">Ver o pedido inteiro</button>'}<button class="sec" data-r="voltar"${rota.saida ? ' style="grid-column:1/-1"' : ''}>Voltar para a lista</button></div>`;
  }
  // conta uma ou mais peças na parada; devolve true quando mudou de parada
  function contar(p, q) {
    p.feito += q; rota.ultimos.push({ p, q }); baixar(p, q);
    if (!rota.saida) { const b = C.bip(), k = norm(p.codigo); b[k] = (b[k] || 0) + q; C.salvarBip(); }
  }
  async function biparRota(codigo) {
    const p = parada(); if (!p || trabalhando) return;
    if (norm(codigo) !== norm(p.codigo)) {
      const outra = rota.paradas.find(x => !x.faltou && resto(x) > 0 && norm(x.codigo) === norm(codigo));
      C.som('erro'); if (!rota.saida) { C.errou(); C.salvarBip(); }
      const pd = prod(p.codigo, p.descricao);
      C.alerta('erro', outra ? 'PEÇA DE OUTRA PARADA' : 'PEÇA ERRADA', `O código ${codigo} não é o desta parada. Devolva a peça.`, 'Pegue: ' + [pd.modelo || p.descricao, corTam(pd)].filter(Boolean).join(', '));
      return;
    }
    let q = 1;
    if (rota.saida && resto(p) > 1) {
      q = await perguntaQtd(`Quantas peças? (faltam ${resto(p)})`, resto(p), 1, resto(p)); if (q === null) return;
      if (parada() !== p) return;
    }
    contar(p, q);
    if (resto(p) > 0) { C.som('ok'); desenharRota(); return; }
    if (parada()) { C.som('ok'); mostrarRota(p); } else fimDasParadas();
  }
  // bip feito na tela do pedido inteiro: também dá baixa no pique da rota
  function bipou(c) {
    if (!rota || rota.saida || !C.atual() || Number(C.atual().id) !== Number(rota.pedidoId)) return;
    const p = rota.paradas.find(x => resto(x) > 0 && norm(x.codigo) === c); if (!p) return;
    p.feito++; p.faltou = false; rota.ultimos.push({ p, q: 1 }); baixar(p, 1);
  }
  function fimDasParadas() {
    const faltou = rota.paradas.some(p => resto(p) > 0);
    if (rota.saida) return faltou ? fimComFalta() : terminarSaida('');
    C.abrirSep();
    if (!faltou) { C.fecharCam(); C.concluir(); } else $('btFalta').click();
  }
  async function naoAchei() {
    const p = parada(); if (!p || trabalhando) return;
    const pd = prod(p.codigo, p.descricao), falta = resto(p);
    if (await C.pergunta('Não achou a peça?', `${pd.modelo || p.descricao}, ${corTam(pd)}. ${falta === 1 ? 'Falta 1 peça' : `Faltam ${falta} peças`}.` + (p.pique ? ` O ${nomePique(p.pique)} vai para contagem, e eu procuro a peça em outro pique.` : ''), ['Não achei', 'Continuar procurando']) !== 0) return;
    let novas = [];
    if (p.pique) {
      trabalhando = true;
      try {
        await enviarFila();
        const j = await api('falta', { pedidoId: rota.pedidoId, numero: String(rota.numero), lista: rota.lista, parada: p.chave, codigo: p.codigo, descricao: p.descricao, pique: p.pique, quantidade: falta, chave: novaChave() });
        if (!j.ok) throw new Error(j.erro);
        novas = j.paradas.map(x => ({ ...x, feito: 0 }));
      } catch (e) { C.som('erro'); C.alerta('erro', 'SEM CONEXÃO', 'Não consegui avisar a falta. Tente de novo.', ''); return; }
      finally { trabalhando = false; }
    }
    const achou = novas.reduce((a, x) => a + x.quantidade, 0), i = rota.paradas.indexOf(p);
    // o que foi achado em outro pique entra no lugar certo do caminho que ainda falta
    if (achou >= falta) { if (p.feito) p.quantidade = p.feito; else rota.paradas.splice(i, 1); } else { p.quantidade -= achou; p.faltou = true; }
    if (novas.length) {
      const feitas = rota.paradas.filter(x => x.faltou || resto(x) <= 0), restam = [...rota.paradas.filter(x => !x.faltou && resto(x) > 0), ...novas];
      restam.sort((a, b) => !a.pique - !b.pique || b.rua - a.rua || a.ap - b.ap);
      rota.paradas = [...feitas, ...restam];
      C.alerta('ok', 'Tem em outro pique', novas.map(x => `${nomePique(x.pique)}: ${plural(x.quantidade, 'peça', 'peças')}`).join(' · '), achou < falta ? `Ainda ${plural(falta - achou, 'peça fica', 'peças ficam')} em falta.` : '');
    }
    if (parada()) mostrarRota(p); else fimDasParadas();
  }
  async function desfazer() {
    const u = rota.ultimos.pop(); if (!u) return;
    const de = parada(); u.p.feito -= u.q; u.p.faltou = false; baixar(u.p, -u.q);
    if (!rota.saida) { const b = C.bip(), k = norm(u.p.codigo); b[k] = Math.max(0, (b[k] || 0) - u.q); C.salvarBip(); }
    rota.aviso = `Bip desfeito. Devolva a peça${u.p.pique ? ' ao ' + nomePique(u.p.pique) : ''} ou bipe de novo`;
    if (parada() !== de) buscarFotos([u.p.codigo], desenharRota);
    desenharRota(); C.focaScan();
  }
  async function fimComFalta() {
    const falta = rota.paradas.filter(p => resto(p) > 0).map(p => `${resto(p)} de ${p.codigo}`).join(', ');
    C.fecharCam();
    if (await C.pergunta('Saída com falta', `Ficou faltando: ${falta}.`, ['Terminar com a falta', 'Continuar depois']) === 0) return terminarSaida('Em falta: ' + falta);
    soltar(false); abrir('inicio');
  }
  async function terminarSaida(motivo) {
    const r = rota; C.fecharCam();
    await enviarFila();
    try { const j = await api('fechar', { pedidoId: r.pedidoId, numero: String(r.numero), lista: r.lista, fim: true, motivo }); if (!j.ok) throw new Error(j.erro); }
    catch (e) { C.som('erro'); C.alerta('erro', 'SEM CONEXÃO', `As baixas do pedido #${r.numero} estão guardadas, mas ele continua na lista.`, 'Abra o pedido de novo quando a internet voltar.'); rota = null; abrir('inicio'); return; }
    rota = null; C.som('fim'); C.alerta('ok', 'Saída registrada', `Pedido #${r.numero}. O pedido e a nota seguem como sempre.`, motivo);
    abrir('inicio');
  }
  // solta a reserva; as baixas já feitas ficam
  function soltar(fim) {
    if (!rota) return;
    const r = rota; rota = null;
    fechar.push({ pedidoId: r.pedidoId, numero: String(r.numero), lista: r.lista, fim }); salvaFila(); enviarFila();
  }
  $('rCorpo').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !rota) return;
    const r = b.dataset.r;
    if (r === 'desfazer') desfazer();
    if (r === 'falta') naoAchei();
    if (r === 'todas') C.abrirSep();
    if (r === 'voltar') { if (rota.saida) { soltar(false); abrir('inicio'); } else $('btVoltar').click(); }
  });

  // ---------- aba Armazém ----------
  function abrir(nome, dados = {}) {
    if (!eu) return;
    vista = { nome, ...dados }; msg('');
    C.cabec('Armazém', C.sessao().nome); C.tela('tArm'); $('aCorpo').innerHTML = '<div class="vazio">Carregando…</div>';
    VISTAS[nome](); window.scrollTo(0, 0);
  }
  const corpo = h => { $('aCorpo').innerHTML = h; };
  const voltar = '<button class="sec" data-a="inicio" style="width:100%;margin-top:16px">Voltar</button>';
  const linhaPeca = (x, extra = '', bts = '') => { const p = prod(x.codigo, x.descricao); return `<div class="a-peca" data-codigo="${esc(x.codigo)}">${foto(p)}<div class="n">${esc(p.modelo || x.descricao || x.codigo)}</div>${extra}<div class="s" style="grid-column:2">${esc(corTam(p))}<br>${esc(x.codigo)}</div>${bts}</div>`; };
  const qtd = x => `<div class="q">${x.quantidade}<small>${x.reservado ? x.reservado + ' reserv.' : 'peças'}</small></div>`;
  const TIPOS = { guardar: 'Guardou', mover: 'Moveu', remover: 'Removeu', contagem: 'Contou', separado: 'Separou', falta: 'Registrou falta', baixa: 'Separando', saida: 'Saída por pedido', conferir: 'Pediu contagem', cancelado: 'Pedido cancelado', fim: 'Terminou o pedido' };
  const quandoFoi = q => new Date(q).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  const linhaHist = m => {
    const doPedido = ['separado', 'falta', 'baixa', 'saida'].includes(m.tipo) && m.piques, sinal = ['guardar', 'mover'].includes(m.tipo) || m.quantidade <= 0 ? '' : '+';
    const oque = doPedido ? ` ${m.tipo === 'falta' ? 'no' : 'o'} pedido #${esc(m.numero)}: ${plural(m.quantidade, 'peça', 'peças')}` : m.tipo === 'fim' ? '' : `${m.quantidade ? ` ${sinal}${m.quantidade}` : ''} em ${esc(m.pique)}${m.numero ? ' · pedido #' + esc(m.numero) : ''}`;
    const extra = [quandoFoi(m.quando), m.quem, doPedido && m.piques.length ? 'de ' + m.piques.join(', ') : '', m.segundos ? `${Math.floor(m.segundos / 60)} min ${m.segundos % 60} s` : '', m.codigo && (m.descricao || m.codigo), m.motivo];
    return `<div class="a-lin"><b>${esc(m.tipo === 'saida' && doPedido ? 'Deu saída:' : TIPOS[m.tipo] || m.tipo)}</b>${oque}<small>${esc(extra.filter(Boolean).join(' · '))}</small></div>`;
  };
  const linhasHist = h => h.length ? h.map(linhaHist).join('') : '<p class="a-passo">Nenhum movimento ainda.</p>';
  const botoesPeca = (codigo, pique) => `<div class="bs">${pique === PG ? `<button class="prim" style="min-height:44px;font-size:15px" data-a="guardarPG" data-codigo="${esc(codigo)}">Guardar</button>` : `<button class="sec" data-a="mover" data-codigo="${esc(codigo)}" data-pique="${pique}">Mover</button>`}${eu.corrige ? `${pique === PG ? '' : `<button class="sec" data-a="contar" data-codigo="${esc(codigo)}" data-pique="${pique}">Contar</button>`}<button class="perigo" data-a="remover" data-codigo="${esc(codigo)}" data-pique="${pique}">Remover</button>` : ''}</div>`;

  function pedidosCom(codigos) {
    const cs = new Set(codigos);
    const ps = C.pedidos().map(p => ({ p, q: p.itens.filter(i => cs.has(i.codigo)).reduce((a, i) => a + i.quantidade, 0) })).filter(x => x.q);
    return `<h3 class="a-h2">Pedidos do varejo que precisam ${codigos.length === 1 ? 'desta peça' : 'destas peças'}</h3>` + (ps.length ? ps.map(({ p, q }) => `<div class="a-lin"><b>#${esc(p.numero)}</b> ${esc(p.cliente)} · ${plural(q, 'peça', 'peças')}<small>${esc(p.loja || '')} · ${esc(C.dataBr(p.data))}</small></div>`).join('') : '<p class="a-passo">Nenhum pedido em aberto agora.</p>');
  }

  const VISTAS = {
    inicio() {
      const n = guarda.get('pendencias', 0);
      corpo(`<p class="a-passo">Bipe uma peça para ver onde ela está, ou um pique para ver o que tem nele.</p>
        <div class="a-menu"><button class="forte" data-a="guardar">Guardar</button><button class="forte" data-a="atacado">Saída atacado</button>
          <button data-a="pg">Para guardar</button><button data-a="pendencias">Pendências${n ? `<i>${n}</i>` : ''}</button><button data-a="historico" style="grid-column:1/-1;min-height:52px">Histórico</button></div>
        <h3 class="a-h2">Abrir um pique</h3><div class="a-mapa"><b></b>${[1, 2, 3, 4].map(a => `<b style="text-align:center">AP${a}</b>`).join('')}
        ${[6, 5, 4, 3, 2, 1, 0].map(r => `<b>Rua ${r}</b>` + [1, 2, 3, 4].map(a => `<button data-a="pique" data-pique="${codPique(r, a)}" aria-label="Rua ${r}, apartamento ${a}">${codPique(r, a)}</button>`).join('')).join('')}</div>`);
    },
    // Guardar: peça, pique, quantidade
    guardar() {
      const v = vista;
      if (!v.peca) return corpo(`<h2 class="a-h">Guardar</h2><p class="a-passo">${v.de === PG ? 'Peça de "Para guardar". ' : ''}1. Bipe a peça.</p>${voltar}`);
      const onde = (v.piques || []).filter(p => ehPique(p.pique));
      const quem = linhaPeca(v.peca);
      if (!v.pique) return corpo(`<h2 class="a-h">Guardar</h2>${quem}<p class="a-passo">2. Bipe o pique onde vai guardar.</p>
        ${onde.length ? `<div class="msg info">Esta peça já está em ${onde.map(p => `<b>${p.nome}</b> (${p.quantidade})`).join(', ')}.</div>` : ''}${v.ultimo ? `<button class="sec" data-a="mesmoPique" style="width:100%">Usar o mesmo pique: ${nomePique(v.ultimo)}</button>` : ''}${voltar}`);
      const jaTem = (onde.find(p => p.pique === v.pique) || { quantidade: 0 }).quantidade;
      corpo(`<h2 class="a-h">Guardar em ${nomePique(v.pique)}</h2>${quem}<p class="a-passo">3. Quantas peças? O pique tem ${jaTem} desta.</p>${campoQtd(v.max || '')}
        <button class="prim" data-a="confirmarGuardar" style="margin-top:12px">Guardar</button><button class="sec" data-a="trocarPique" style="width:100%;margin-top:8px">Trocar o pique</button>${voltar}`);
      $('aQtd').focus();
    },
    async pique() {
      const v = vista, j = await pede('pique', { pique: v.pique }); if (vista !== v) return; if (!j) return corpo(voltar);
      v.itens = j.itens;
      const des = () => corpo(`<h2 class="a-h">${esc(j.nome)}${ehPique(v.pique) ? ` <small style="font-size:15px;color:var(--sub)">${v.pique}</small>` : ''}</h2>
        <p class="a-passo">${j.itens.length ? `${plural(j.itens.reduce((a, x) => a + x.quantidade, 0), 'peça', 'peças')}, ${plural(j.itens.length, 'código', 'códigos')}.` : v.pique === PG ? 'Nada esperando para guardar.' : 'Pique vazio.'}</p>
        ${j.itens.map(x => (x.conferir ? '<div class="msg erro">Precisa contar esta peça:</div>' : '') + linhaPeca(x, qtd(x), botoesPeca(x.codigo, v.pique))).join('')}
        ${j.itens.length && v.pique !== PG ? pedidosCom(j.itens.map(x => x.codigo)) : ''}<h3 class="a-h2">Histórico</h3>${linhasHist(j.historico)}${voltar}`);
      des(); buscarFotos(j.itens.map(x => x.codigo), () => vista === v && des());
    },
    async peca() {
      const v = vista, j = await pede('peca', { codigo: v.codigo }); if (vista !== v) return; if (!j) return corpo(voltar);
      v.itens = j.piques.map(x => ({ ...x, codigo: v.codigo }));
      corpo(`${linhaPeca(v.peca)}<h3 class="a-h2">Onde está</h3>
        ${j.piques.length ? j.piques.map(x => `<div class="a-peca" style="grid-template-columns:minmax(0,1fr) auto"><button class="sec" data-a="pique" data-pique="${x.pique}" style="justify-self:start">${esc(x.nome)}</button>${qtd(x)}${x.conferir ? '<div class="s" style="grid-column:1/-1;color:#8c1d12">Precisa contar</div>' : ''}${botoesPeca(v.codigo, x.pique)}</div>`).join('') : '<div class="msg erro">Esta peça ainda não tem endereço.</div>'}
        <button class="prim" data-a="guardarEsta">Guardar esta peça</button>${pedidosCom([v.codigo])}<h3 class="a-h2">Histórico</h3>${linhasHist(j.historico)}${voltar}`);
    },
    mover() {
      const v = vista, x = v.item;
      if (!v.pique) return corpo(`<h2 class="a-h">Mover de ${nomePique(v.de)}</h2>${linhaPeca(x, qtd(x))}<p class="a-passo">Bipe o pique de destino.</p>${voltar}`);
      corpo(`<h2 class="a-h">Mover de ${nomePique(v.de)} para ${nomePique(v.pique)}</h2>${linhaPeca(x, qtd(x))}<p class="a-passo">Quantas peças?</p>${campoQtd(x.quantidade - x.reservado)}<button class="prim" data-a="confirmarMover" style="margin-top:12px">Mover</button>${voltar}`);
      $('aQtd').focus();
    },
    async atacado() {
      const v = vista, j = v.pedidos ? v : await pede('atacado'); if (vista !== v) return; if (!j) return corpo(voltar);
      v.pedidos = [...j.pedidos].sort((x, y) => y.numero - x.numero); // o mais novo primeiro
      corpo(`<h2 class="a-h">Saída por pedido</h2><p class="a-passo">Escolha o pedido do atacado, ou digite o número. O pedido no Bling não muda.</p>
        <form id="aNum" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin-bottom:12px"><input id="aNumero" inputmode="numeric" autocomplete="off" placeholder="Número do pedido" aria-label="Número do pedido"><button class="sec">Abrir</button></form>
        ${v.pedidos.length ? v.pedidos.map(p => `<button class="card" data-a="saida" data-id="${esc(p.id)}"><div class="l1"><span class="num">#${esc(p.numero)}</span><span class="pc">${esc(C.dataBr(p.data))}</span></div><div class="l2">${esc(p.cliente)}${p.feito ? ' · saída já registrada' : ''}</div></button>`).join('') : '<div class="vazio">Nenhum pedido do atacado esperando saída.</div>'}${voltar}`);
    },
    async pendencias() {
      const v = vista, j = await pede('pendencias'); if (vista !== v) return; if (!j) return corpo(voltar);
      guarda.set('pendencias', j.contar.length + j.semBaixa.length);
      corpo(`<h2 class="a-h">Pendências</h2><h3 class="a-h2">Contar (${j.contar.length})</h3>${j.contar.map(x => linhaPeca(x, '', `<div class="s" style="grid-column:1/-1">${esc(x.nome)}: ${esc(x.motivo || '')}</div><div class="bs"><button class="sec" data-a="pique" data-pique="${x.pique}">Abrir ${esc(x.nome)}</button></div>`)).join('') || '<p class="a-passo">Nada para contar.</p>'}
        <h3 class="a-h2">Conferidos sem baixa (${j.semBaixa.length})</h3>${j.semBaixa.map(p => `<div class="a-peca" style="grid-template-columns:1fr"><div class="n">#${esc(p.numero)} · ${esc(p.canal)}</div><div class="bs"><button class="sec" data-a="saida" data-id="${esc(p.id)}">Dar baixa</button>${eu.corrige ? `<button class="perigo" data-a="dispensar" data-id="${esc(p.id)}" data-numero="${esc(p.numero)}">Já acertado</button>` : ''}</div></div>`).join('') || '<p class="a-passo">Nenhum.</p>'}
        <h3 class="a-h2">Cancelados depois de separados (${j.cancelados.length})</h3>${j.cancelados.map(c => `<div class="a-lin"><b>#${esc(c.numero)}</b> ${plural(c.pecas, 'peça foi', 'peças foram')} para "Para guardar"<small>Veja também se a nota precisa ser cancelada.</small></div>`).join('') || '<p class="a-passo">Nenhum.</p>'}${voltar}`);
      buscarFotos(j.contar.map(x => x.codigo), () => {});
    },
    async historico() {
      const v = vista; if (v.pessoa === undefined) { v.pessoa = C.sessao().nome; v.grupo = ''; }
      const j = await pede('historico', { pessoa: v.pessoa }); if (vista !== v) return; if (!j) return corpo(voltar);
      const GRUPOS = { sep: ['Separações', ['separado', 'falta', 'baixa', 'saida']], ent: ['Entradas', ['guardar']], mov: ['Transferências', ['mover']], out: ['Outros', ['remover', 'contagem', 'conferir', 'cancelado']] };
      const hoje = new Date().toDateString(), doDia = j.historico.filter(x => new Date(x.quando).toDateString() === hoje);
      const conta = (g, ts) => { const l = doDia.filter(x => ts.includes(x.tipo)); return `<div><b>${l.length}</b><span>${g}</span><small>${plural(l.reduce((a, x) => a + x.quantidade, 0), 'peça', 'peças')}</small></div>`; };
      v.desenhar = () => corpo(`<h2 class="a-h">Histórico</h2>
        <select id="aPessoa" aria-label="De quem">${[...new Set([v.pessoa, C.sessao().nome, ...j.pessoas, ''])].map(p => `<option value="${esc(p)}"${p === v.pessoa ? ' selected' : ''}>${esc(p || 'Todas as pessoas')}</option>`).join('')}</select>
        <h3 class="a-h2">Hoje</h3><div class="a-hoje">${conta('separações', ['separado', 'saida'])}${conta('entradas', ['guardar'])}${conta('transferências', ['mover'])}</div>
        <div class="a-grupos">${[['', ['Tudo']], ...Object.entries(GRUPOS)].map(([g, [t]]) => `<button data-a="grupo" data-grupo="${g}" class="${g === v.grupo ? 'prim' : 'sec'}">${t}</button>`).join('')}</div>
        ${linhasHist(v.grupo ? j.historico.filter(x => GRUPOS[v.grupo][1].includes(x.tipo)) : j.historico)}${voltar}`);
      v.desenhar();
    }
  };

  const campoQtd = v => `<div class="a-qtd"><button type="button" class="sec" data-q="-1" aria-label="Menos uma">−</button><input id="aQtd" type="number" inputmode="numeric" min="1" step="1" value="${v}" aria-label="Quantidade"><button type="button" class="sec" data-q="1" aria-label="Mais uma">+</button></div>`;
  function maisMenos(e) { const b = e.target.closest('[data-q]'); if (!b) return false; const i = b.parentNode.querySelector('input'); i.value = Math.max(0, (Number(i.value) || 0) + Number(b.dataset.q)); return true; }
  $('dCorpo').addEventListener('click', maisMenos);
  async function perguntaQtd(tit, valor, min, max, extra = '') {
    for (let aviso = ''; ;) {
      $('dTit').textContent = tit;
      $('dCorpo').innerHTML = campoQtd(valor) + extra + (aviso ? `<div class="msg erro">${aviso}</div>` : '');
      const r = C.pergunta(null, null, ['Confirmar', 'Cancelar'], true); const i = $('dCorpo').querySelector('input'); i.focus(); i.select();
      if (await r !== 0) return null;
      const q = Number(i.value); if (i.value !== '' && Number.isInteger(q) && q >= min && q <= max) return q;
      aviso = `Digite um número de ${min} a ${max}.`; valor = i.value;
    }
  }

  // acha a peça no Bling pelo código bipado; com dois parecidos, a pessoa escolhe
  async function acharPeca(codigo) {
    if (prods[codigo] && Date.now() - prods[codigo].t < 25 * 60e3) return { codigo, descricao: prods[codigo].nome };
    if (trabalhando) return null;
    trabalhando = true; msg('Procurando a peça…', 'info');
    let j; try { j = await api('produtos', { codigos: [codigo] }); } catch (e) { j = { ok: false, ocupado: true }; } finally { trabalhando = false; }
    msg('');
    let p = (j.produtos || [])[0];
    if (!p && (j.parecidos || []).length) { const n = await C.pergunta('Qual é a peça?', 'Há mais de um cadastro com este código, com e sem zero no início.', [...j.parecidos.map(x => `${x.codigo}: ${x.nome}`), 'Cancelar']); p = j.parecidos[n]; if (!p) return null; }
    if (p) { prods[p.codigo] = { ...p, t: Date.now() }; return { codigo: p.codigo, descricao: p.nome }; }
    if (j.ocupado) { const n = await C.pergunta('O Bling não respondeu', `Não consegui ler o nome da peça ${codigo}. Quer seguir só com o código?`, ['Seguir', 'Cancelar']); return n === 0 ? { codigo, descricao: '' } : null; }
    C.som('erro'); msg(j.erro); return null;
  }
  async function escolherGuardar(codigo, de) {
    const v = vista, peca = await acharPeca(codigo); if (!peca || vista !== v) return;
    const j = await pede('peca', { codigo: peca.codigo }); if (!j || vista !== v) return;
    C.som('ok'); const pg = j.piques.find(p => p.pique === PG);
    if (de !== PG && pg && pg.quantidade > 0 && await C.pergunta('De onde veio?', `Há ${plural(pg.quantidade, 'peça desta', 'peças desta')} em "Para guardar".`, ['De Para guardar', 'Da produção']) === 0) de = PG;
    Object.assign(v, { nome: 'guardar', peca, piques: j.piques, pique: null, de: de || '', max: de === PG && pg ? pg.quantidade : '' }); VISTAS.guardar(); C.focaScan();
  }

  // o bip chega aqui primeiro; true = era do Armazém ou da rota
  function bipar(codigo) {
    if (ligada('tRota') && rota) { biparRota(codigo); return true; }
    if (!ligada('tArm') || !vista) return false;
    if (trabalhando) return true;
    msg('');
    const v = vista, pq = ehPique(codigo);
    if (v.nome === 'guardar') {
      if (v.peca && pq) { v.pique = codigo; C.som('ok'); VISTAS.guardar(); }
      else if (pq) { C.som('erro'); msg('Bipe primeiro a peça, depois o pique.'); }
      else if (v.peca && !v.pique && codigo !== v.peca.codigo) { C.som('erro'); msg('Isso não é um pique. Bipe a etiqueta do pique, ou toque em Voltar para trocar a peça.'); }
      else if (!v.peca) escolherGuardar(codigo, v.de);
    } else if (v.nome === 'mover') {
      if (!pq || codigo === v.de) { C.som('erro'); msg('Bipe a etiqueta do pique de destino.'); } else { v.pique = codigo; C.som('ok'); VISTAS.mover(); }
    } else if (pq) { C.som('ok'); abrir('pique', { pique: codigo }); }
    else acharPeca(codigo).then(peca => { if (peca && vista === v) { C.som('ok'); abrir('peca', { codigo: peca.codigo, peca }); } });
    return true;
  }

  async function abrirSaida(id) {
    if (trabalhando) return;
    trabalhando = true; msg('Montando o caminho…', 'info');
    try {
      if (!await enviarFila()) throw new Error('Ainda há baixas esperando a internet.');
      rota = await pedirRota('saida', { pedidoId: Number(id) }); rota.saida = true;
      rota.levou = Object.values(rota.ja).reduce((a, q) => a + Math.max(0, q), 0);
      msg('');
    } catch (e) { rota = null; C.som('erro'); msg(/fetch|network|abort|timed/i.test(e.message) ? 'Sem conexão. Tente de novo.' : e.message); return; }
    finally { trabalhando = false; }
    if (parada()) mostrarRota(null); else terminarSaida('');
  }

  $('aCorpo').addEventListener('change', e => { if (e.target.id === 'aPessoa' && vista) { vista.pessoa = e.target.value; VISTAS.historico(); } });
  $('aCorpo').addEventListener('submit', async e => { e.preventDefault(); if (e.target.id !== 'aNum') return; const v = vista, j = await pede('numero', { numero: $('aNumero').value.trim() }); if (j && vista === v) { v.pedidos = j.pedidos; VISTAS.atacado(); } });
  $('aCorpo').addEventListener('click', async e => {
    if (maisMenos(e)) return;
    const b = e.target.closest('[data-a]'); if (!b || trabalhando) return;
    const { a, codigo, pique } = b.dataset, v = vista, item = () => (v.itens || []).find(x => x.codigo === codigo && x.pique === pique);
    const q = () => { const i = $('aQtd'), n = Number(i.value); if (i.value === '' || !Number.isInteger(n) || n < 1) { C.som('erro'); msg('Digite a quantidade.'); return null; } return n; };
    if (['inicio', 'guardar', 'atacado', 'pendencias', 'historico'].includes(a)) abrir(a);
    else if (a === 'grupo') { v.grupo = b.dataset.grupo; v.desenhar(); }
    else if (a === 'pg') abrir('pique', { pique: PG });
    else if (a === 'pique') abrir('pique', { pique });
    else if (a === 'guardarPG') { abrir('guardar', { de: PG }); escolherGuardar(codigo, PG); }
    else if (a === 'guardarEsta') { abrir('guardar'); escolherGuardar(v.codigo); }
    else if (a === 'mesmoPique') { v.pique = v.ultimo; VISTAS.guardar(); }
    else if (a === 'trocarPique') { v.pique = null; VISTAS.guardar(); C.focaScan(); }
    else if (a === 'confirmarGuardar') {
      const n = q(); if (!n) return;
      if (n > 200 && await C.pergunta('Confira a quantidade', `São mesmo ${n} peças?`, ['Sim', 'Corrigir']) !== 0) return;
      v.chave = v.chave || novaChave(); // a mesma chave se precisar tentar de novo: não conta em dobro
      const j = await pede('guardar', { codigo: v.peca.codigo, descricao: v.peca.descricao, pique: v.pique, quantidade: n, de: v.de, chave: v.chave }); if (!j) return;
      C.som('fim'); const txt = `Guardado: ${plural(n, 'peça', 'peças')} em ${j.nome}. Agora há ${j.saldo} desta peça lá.`, ultimo = v.pique;
      abrir('guardar', { ultimo }); msg(txt, 'info');
    }
    else if (a === 'mover') abrir('mover', { item: item(), de: pique });
    else if (a === 'confirmarMover') {
      const n = q(); if (!n) return; v.chave = v.chave || novaChave();
      const j = await pede('mover', { codigo: v.item.codigo, descricao: v.item.descricao, de: v.de, pique: v.pique, quantidade: n, chave: v.chave }); if (!j) return;
      C.som('fim'); abrir('pique', { pique: v.pique });
    }
    else if (a === 'contar' || a === 'remover') {
      if (!eu.corrige) return msg(CORRIGE);
      const x = item(), tira = a === 'remover'; let motivo = '';
      if (tira) { const ms = ['Defeito', 'Peça perdida', 'Uso interno', 'Guardado por engano', 'Cancelar'], n = await C.pergunta('Por que remover?', `${nomePique(pique)}: há ${x.quantidade}.`, ms); if (n < 0 || n > 3) return; motivo = ms[n]; }
      const n = await perguntaQtd(tira ? `Remover quantas? (há ${x.quantidade})` : `Quantas há de verdade em ${nomePique(pique)}?`, tira ? 1 : '', tira ? 1 : 0, tira ? Math.max(1, x.quantidade) : 5000); if (n === null) return;
      const j = await pede(a, { codigo, descricao: x.descricao, pique, quantidade: n, motivo, chave: novaChave() }); if (!j) return;
      C.som('fim'); abrir(v.nome, v.nome === 'peca' ? { codigo: v.codigo, peca: v.peca } : { pique: v.pique });
      if (!tira) msg(j.antes === n ? 'Contagem certa.' : `Corrigido: o sistema tinha ${j.antes}, agora tem ${n}.`, 'info');
    }
    else if (a === 'saida') abrirSaida(b.dataset.id);
    else if (a === 'dispensar') { if (await C.pergunta('Tirar da lista?', `O pedido #${b.dataset.numero} sai das pendências sem mexer no saldo.`, ['Já está acertado', 'Cancelar']) !== 0) return; if (await pede('fechar', { pedidoId: Number(b.dataset.id), numero: b.dataset.numero, fim: true, motivo: 'marcado como acertado' })) abrir('pendencias'); }
  });
  $('abas').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.dataset.aba === 'arm' ? abrir('inicio') : C.abrirLista(); });

  // pergunta uma vez por login se o armazém está ligado; sem resposta boa, as abas não aparecem
  let quem = '';
  async function ligar() {
    const s = C.sessao(); if (!s || (eu && quem === s.nome)) return;
    eu = null; quem = s.nome;
    try { const j = await api('entrar', {}, 10000); if (j.ok && C.sessao() && C.sessao().nome === s.nome) { eu = j; if (ligada('tLista')) tela('tLista'); enviarFila(); } else quem = ''; } catch (e) { quem = ''; }
  }
  function tela(id) {
    if (id === 'tEntrar') { eu = null; rota = null; quem = ''; vista = null; }
    if (id !== 'tArm') vista = null;
    const abas = !!eu && (id === 'tLista' || id === 'tArm');
    $('abas').hidden = !abas; document.body.classList.toggle('com-abas', abas);
    for (const b of $('abas').children) b.classList.toggle('on', (b.dataset.aba === 'arm') === (id === 'tArm'));
    if (id === 'tArm' || id === 'tRota') { $('fScan').hidden = false; $('btConcluir').hidden = true; }
    $('iScan').placeholder = id === 'tArm' ? 'Peça ou pique' : 'Bipe a peça';
  }
  return { tela, bipar, bipou, abrirRota, usaBarra: () => ligada('tArm') || ligada('tRota'),
    naLista: () => { soltar(false); ligar(); },
    concluiu: p => { const r = rota && Number(rota.pedidoId) === Number(p.id); if (r) soltar(true); return !!r; },
    ocupado: () => fila.length + fechar.length > 0 || trabalhando || !!rota || (ligada('tArm') && !!vista && vista.nome !== 'inicio') };
};
