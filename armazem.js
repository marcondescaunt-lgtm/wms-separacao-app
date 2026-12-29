// Armazém: em qual pique fica cada referência (64 piques: ruas 0 a 8, lados esquerdo e direito, apartamentos 1 a 4) e separação pelo endereço.
// O endereço vale para a referência (cadastro pai do Bling: nome e OF), em todos os tamanhos. Não existe quantidade nem baixa.
// Usa o login, a leitura e o Concluir do coletor (index.html). Códigos de peça e de pique são texto, com os zeros do início.
window.montarArmazem = function (C) {
  const API = 'https://n8n.54-207-61-229.sslip.io/webhook/wms-armazem-enderecos';
  const $ = id => document.getElementById(id), { esc, norm, guarda } = C;
  const ehPique = c => /^\d{3}$/.test(c) && Number(c) >= 1 && Number(c) <= 64;
  const antiga = c => /^\d{4}$/.test(c) && Number(c) >= 1 && Number(c) <= 36; // etiquetas de antes dos dois lados
  // na ordem das etiquetas: rua 0 só do lado esquerdo, ruas 1 a 7 com os dois, rua 8 só do direito
  const PIQUES = Array.from({ length: 64 }, (_, i) => String(i + 1).padStart(3, '0'));
  const ruaDe = c => Math.floor((Number(c) + 3) / 8), apDe = c => (c - 1) % 4 + 1, ladoDe = c => c > 60 || (c > 4 && (c - 5) % 8 > 3) ? 'D' : 'E';
  const LADO = { E: 'esquerdo', D: 'direito' }, PONTO = ['', 'começo', 'antes do meio', 'meio', 'fim'];
  const nomePique = c => ehPique(c) ? `R${ruaDe(c)}-AP${apDe(c)} ${ladoDe(c) === 'D' ? 'DIR' : 'ESQ'}` : 'Sem endereço';
  const novaChave = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const simples = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const todosTam = 'Todos os tamanhos';

  let eu = null, vista = null, rota = null, trabalhando = false, lista = [];
  $('tSep').insertAdjacentHTML('afterend', '<section class="tela" id="tArm"><div id="aMsg"></div><div id="aCorpo"></div></section><section class="tela" id="tRota"><div id="rCorpo"></div></section>');
  document.body.insertAdjacentHTML('beforeend', '<nav id="abas" hidden><button data-aba="sep" class="on">Separar</button><button data-aba="blend">TikTok Blend</button><button data-aba="arm">Armazém</button><button data-aba="inv">Inventário</button></nav>');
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
  const prods = {}; // codigo -> { alvo, nome, modelo, cor, tamanho, foto, t }; a foto do Bling vence, então vale 25 min
  const fresco = c => prods[c] && Date.now() - prods[c].t < 25 * 60e3;
  const lembra = ps => { for (const p of ps || []) prods[p.codigo] = { ...p, t: Date.now() }; };
  function daDescricao(d) {
    const pega = n => ((String(d || '').match(new RegExp(n + '\\s*:\\s*([^;)]+)', 'i')) || [])[1] || '').trim();
    const nome = String(d || '').replace(/\s*(cor|tamanho)\s*:.*$/i, '').replace(/\s+/g, ' ').trim();
    return { nome, modelo: nome.replace(/\s*OF:\s*\S+/i, ''), cor: pega('cor'), tamanho: pega('tamanho'), foto: '' };
  }
  const prod = (codigo, desc) => prods[codigo] || daDescricao(desc);
  async function buscarFotos(codigos, pronto) {
    const falta = [...new Set(codigos)].filter(c => c && !fresco(c)).slice(0, 40);
    if (!falta.length) return;
    try { const j = await api('produtos', { codigos: falta }); lembra(j.produtos); if ((j.produtos || []).length) pronto(); } catch (e) {}
  }
  const foto = p => `<div class="a-foto">${p && p.foto ? `<img src="${esc(p.foto)}" alt="">` : 'sem foto'}</div>`;
  const corTam = p => [p.cor, p.tamanho && 'tamanho ' + p.tamanho].filter(Boolean).join(', ');
  document.addEventListener('error', e => { if (e.target.matches && e.target.matches('.a-foto img')) e.target.parentNode.textContent = 'sem foto'; }, true);

  // ---------- "não achei": fica no celular até o servidor confirmar, para não travar a separação ----------
  let fila = guarda.get('duvidas', []), enviando = false;
  async function enviarFila() {
    if (enviando || !fila.length || !C.sessao() || !eu) return;
    enviando = true;
    try { while (fila.length) { await api('duvida', fila[0]); fila.shift(); guarda.set('duvidas', fila); } } catch (e) {}
    enviando = false;
  }
  setInterval(enviarFila, 4000);

  // ---------- separação: parada por parada ----------
  const resto = p => p.quantidade - p.feito;
  const parada = () => rota && rota.paradas.find(p => !p.faltou && resto(p) > 0);
  const naOrdem = ps => ps.sort((a, b) => !a.pique - !b.pique || b.rua - a.rua || a.ap - b.ap || b.lado.localeCompare(a.lado));
  function aviso(de, p) {
    if (!p.pique) return 'Peça sem endereço: procure e bipe';
    if (!de || !de.pique) return `Vá para a Rua ${p.rua}, lado ${LADO[p.lado]}, apartamento ${p.ap}`;
    if (de.pique === p.pique) return 'Mesmo apartamento, outra peça';
    if (de.rua === p.rua) return de.ap === p.ap ? `Mesmo apartamento, agora do lado ${LADO[p.lado]}` : `Continue na Rua ${p.rua}, vá ao apartamento ${p.ap}, lado ${LADO[p.lado]}`;
    return `Vá para a Rua ${p.rua}, lado ${LADO[p.lado]}`;
  }
  // Chamada depois de "pegar" o pedido. Se algo falhar, ou se nenhuma peça tiver endereço, devolve false e abre a tela de sempre.
  async function abrirRota() {
    rota = null;
    if (!eu || !eu.rota) return false;
    const p = C.atual(), bip = C.bip();
    let j; try { j = await api('rota', { itens: p.itens }, 15000); } catch (e) { return false; }
    if (!j.ok || !j.paradas.some(x => x.pique)) return false;
    lembra(j.produtos);
    rota = { pedidoId: p.id, numero: p.numero, ultimos: [], paradas: j.paradas.map(x => ({ ...x, feito: Math.min(x.quantidade, bip[norm(x.codigo)] || 0) })) };
    if (parada()) mostrarRota(null); else fimDasParadas();
    return true;
  }
  function mostrarRota(de) {
    const p = parada(); if (!p) return;
    rota.aviso = aviso(de, p);
    C.cabec('Pedido #' + rota.numero, C.sessao().nome);
    C.tela('tRota'); desenharRota();
    buscarFotos(rota.paradas.map(x => x.codigo), () => ligada('tRota') && desenharRota());
  }
  function desenharRota() {
    const p = parada(); if (!p) return;
    const pd = prod(p.codigo, p.descricao), n = rota.paradas.indexOf(p) + 1, tot = rota.paradas.reduce((a, x) => a + x.quantidade, 0), feito = rota.paradas.reduce((a, x) => a + x.feito, 0);
    const atual = C.atual();
    $('rCorpo').innerHTML = `
      ${atual && atual.prioridade ? '<span class="pri-faixa">PRIORIDADE: CLIENTE EM LOJA ESPERANDO</span>' : ''}${atual && atual.aviso ? `<div class="msg info">Atenção: ${esc(atual.aviso)}.</div>` : ''}
      <div class="r-aviso${p.pique ? '' : ' sem'}" aria-live="polite">${esc(rota.aviso)}</div>
      ${p.pique ? `<div class="r-local"><div><small>Rua</small><b>${p.rua}</b></div><div><small>Apartamento</small><b>${p.ap}</b></div><p class="${p.lado === 'D' ? 'dir' : 'esq'}">Lado ${LADO[p.lado]}, ${PONTO[p.ap]}</p></div>` : ''}
      ${p.duvida ? `<div class="msg info">Confira o lugar: ${esc(p.duvida)}.</div>` : ''}${!p.pique && p.parecido ? `<div class="msg info">O mesmo modelo, de outra OF, fica em ${esc(p.parecido)}.</div>` : ''}
      ${p.pique && p.outros.length ? `<div class="r-outros">Também fica em ${p.outros.map(nomePique).join(', ')}</div>` : ''}
      <div class="r-peca">${foto(pd)}<div><div class="m">${esc(pd.nome || p.descricao)}</div>
        <div class="t"><small>Cor</small>${esc(pd.cor || '-')}</div><div class="t"><small>Tamanho</small>${esc(pd.tamanho || '-')}</div>
        <div class="r-conta">${p.feito} de ${p.quantidade}</div><div class="k">${esc(p.codigo)}</div></div></div>
      <div class="prog" style="margin-top:14px"><i style="width:${tot ? feito / tot * 100 : 0}%"></i></div>
      <div style="color:var(--sub);font-size:14px;margin-top:-8px">Parada ${n} de ${rota.paradas.length} · ${esc((atual && atual.cliente) || '')}</div>
      <div class="r-bts"><button class="sec" data-r="desfazer"${rota.ultimos.length ? '' : ' disabled'}>Desfazer último bip</button><button class="perigo" data-r="falta">Não achei a peça</button>
        <button class="sec" data-r="todas">Ver o pedido inteiro</button><button class="sec" data-r="voltar">Voltar para a lista</button></div>`;
  }
  function marcar(p, q) { p.feito += q; const b = C.bip(), k = norm(p.codigo); b[k] = Math.max(0, (b[k] || 0) + q); C.salvarBip(); }
  function biparRota(codigo) {
    const p = parada(); if (!p) return;
    if (norm(codigo) !== norm(p.codigo)) {
      const outra = rota.paradas.find(x => !x.faltou && resto(x) > 0 && norm(x.codigo) === norm(codigo)), pd = prod(p.codigo, p.descricao);
      C.som('erro'); C.errou(); C.salvarBip();
      C.alerta('erro', outra ? 'PEÇA DE OUTRA PARADA' : 'PEÇA ERRADA', `O código ${codigo} não é o desta parada. Devolva a peça.`, 'Pegue: ' + [pd.modelo || p.descricao, corTam(pd)].filter(Boolean).join(', '));
      return;
    }
    marcar(p, 1); rota.ultimos.push(p);
    if (resto(p) > 0) { C.som('ok'); desenharRota(); return; }
    if (parada()) { C.som('ok'); mostrarRota(p); } else fimDasParadas();
  }
  // bip feito na tela do pedido inteiro: também conta na parada
  function bipou(c) {
    if (!rota || !C.atual() || Number(C.atual().id) !== Number(rota.pedidoId)) return;
    const p = rota.paradas.find(x => resto(x) > 0 && norm(x.codigo) === c); if (!p) return;
    p.feito++; p.faltou = false; rota.ultimos.push(p);
  }
  function fimDasParadas() {
    const faltou = rota.paradas.some(p => resto(p) > 0);
    C.abrirSep();
    if (!faltou) { C.fecharCam(); C.concluir(); } else $('btFalta').click();
  }
  async function naoAchei() {
    const p = parada(); if (!p) return;
    const pd = prod(p.codigo, p.descricao), [outro, ...outros] = p.outros;
    if (await C.pergunta('Não achou a peça?', `${pd.modelo || p.descricao}, ${corTam(pd)}.` + (p.pique ? ` O endereço ${nomePique(p.pique)} fica marcado para conferir.` + (outro ? ` Esta referência também fica em ${nomePique(outro)}: vou mandar você para lá.` : '') : ''), ['Não achei', 'Continuar procurando']) !== 0 || parada() !== p) return;
    if (p.pique) {
      fila.push({ alvo: p.alvo, nomePeca: pd.nome || p.descricao, codigo: p.codigo, pique: p.pique, pedidoId: rota.pedidoId, numero: String(rota.numero), chave: novaChave() });
      guarda.set('duvidas', fila); enviarFila();
    }
    const de = { ...p };
    if (outro) {
      Object.assign(p, { pique: outro, rua: ruaDe(outro), ap: apDe(outro), lado: ladoDe(outro), outros, duvida: '' });
      rota.paradas = [...rota.paradas.filter(x => x.faltou || resto(x) <= 0), ...naOrdem(rota.paradas.filter(x => !x.faltou && resto(x) > 0))];
    } else p.faltou = true;
    if (parada()) mostrarRota(de); else fimDasParadas();
  }
  function desfazer() {
    const p = rota.ultimos.pop(); if (!p) return;
    marcar(p, -1); p.faltou = false;
    rota.aviso = `Bip desfeito. Devolva a peça${p.pique ? ' ao ' + nomePique(p.pique) : ''} ou bipe de novo`;
    desenharRota(); C.focaScan();
  }
  $('rCorpo').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !rota) return;
    const r = b.dataset.r;
    if (r === 'desfazer') desfazer();
    if (r === 'falta') naoAchei();
    if (r === 'todas') C.abrirSep();
    if (r === 'voltar') $('btVoltar').click();
  });

  // ---------- aba Armazém ----------
  function abrir(nome, dados = {}) {
    if (!eu) return;
    vista = { nome, ...dados }; msg('');
    C.cabec('Armazém', C.sessao().nome); C.tela('tArm');
    VISTAS[nome](); window.scrollTo(0, 0);
  }
  // desenha com o que já tem no celular e atualiza quando a resposta chega
  async function atualizar() {
    const v = vista;
    try { const j = await api('enderecos'); if (j.ok) { lista = j.enderecos; if (vista === v && v.desenhar) v.desenhar(); } } catch (e) { if (vista === v) msg('Sem conexão com o armazém. A lista pode estar desatualizada.'); }
  }
  const corpo = h => { $('aCorpo').innerHTML = h; };
  const voltar = '<button class="sec" data-a="inicio" style="width:100%;margin-top:16px">Voltar</button>';
  const quandoFoi = q => new Date(q).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  const cartao = (x, meio = '', bts = '') => `<div class="a-peca">${foto(prods[x.codigo])}<div class="n">${esc(x.nome)}</div><div class="s">${todosTam}${meio}</div>${bts}</div>`;
  const naPosicao = (a, b) => a.pique.localeCompare(b.pique) || a.nome.localeCompare(b.nome);
  const duvida = x => x.duvida ? `<div class="a-duv">Confira: ${esc(x.duvida)}</div>` : '';
  const dadosDe = x => `data-alvo="${esc(x.alvo)}" data-pique="${x.pique}"`;
  const botoes = x => `<div class="bs">${x.duvida ? `<button class="sec" data-a="aqui" ${dadosDe(x)}>Está aqui</button>` : ''}<button class="sec" data-a="mover" ${dadosDe(x)}>Mudar de lugar</button>${eu.corrige ? `<button class="perigo" data-a="remover" ${dadosDe(x)}>Remover</button>` : ''}</div>`;
  const quemPos = x => `<br>${esc(x.quem)}, ${quandoFoi(x.quando)}`;
  const noPique = c => lista.filter(x => x.pique === c).sort(naPosicao);
  const acha = d => lista.find(x => x.alvo === d.alvo && x.pique === d.pique);
  // o endereço guardado tem o formato da tela de peça
  const comoPeca = x => ({ codigo: x.codigo, alvo: x.alvo, nome: x.nome });

  function pedidosCom(xs) {
    const alvos = new Set(xs.map(x => x.alvo)), cs = new Set(xs.map(x => simples(x.nome))), codigos = new Set(xs.map(x => x.codigo));
    const ps = C.pedidos().map(p => ({ p, q: p.itens.filter(i => { const d = prod(i.codigo, i.descricao); return codigos.has(i.codigo) || (d.alvo ? alvos.has(d.alvo) : cs.has(simples(d.nome))); }).reduce((a, i) => a + i.quantidade, 0) })).filter(x => x.q);
    return `<h3 class="a-h2">Pedidos do varejo que precisam ${xs.length === 1 ? 'desta peça' : 'destas peças'}</h3>` + (ps.length ? ps.map(({ p, q }) => `<div class="a-lin"><b>#${esc(p.numero)}</b> ${esc(p.cliente)} · ${plural(q, 'peça', 'peças')}<small>${esc(p.loja || '')} · ${esc(C.dataBr(p.data))}</small></div>`).join('') : '<p class="a-passo">Nenhum pedido em aberto agora.</p>');
  }
  const TIPOS = { guardar: 'Guardou', mover: 'Mudou de lugar', remover: 'Removeu', duvida: 'Não achou', separado: 'Separou', falta: 'Registrou falta' };
  const linhaHist = m => {
    const doPedido = ['separado', 'falta'].includes(m.tipo);
    const oque = doPedido ? ` ${m.tipo === 'falta' ? 'no' : 'o'} pedido #${esc(m.numero)}: ${plural(m.pecas, 'peça', 'peças')}` : ` ${m.tipo === 'mover' ? 'para' : m.tipo === 'remover' ? 'de' : 'em'} ${esc(m.pique)}${m.numero ? ' · pedido #' + esc(m.numero) : ''}`;
    return `<div class="a-lin"><b>${TIPOS[m.tipo] || esc(m.tipo)}</b>${oque}<small>${esc([quandoFoi(m.quando), m.quem, m.segundos ? `${Math.floor(m.segundos / 60)} min ${m.segundos % 60} s` : '', m.nome, m.motivo].filter(Boolean).join(' · '))}</small></div>`;
  };

  const VISTAS = {
    inicio() {
      const v = vista;
      corpo(`<button class="prim" data-a="guardar">Guardar</button>
        <input id="aBusca" type="search" autocomplete="off" placeholder="Buscar por nome, OF ou código" aria-label="Buscar no armazém"><div id="aAchou"></div>
        <div id="aFora"><p class="a-passo">Ou bipe uma peça para ver onde ela fica, ou um pique para ver o que tem nele.</p><div id="aMapa"></div>
        <a class="a-3d" href="mapa/">Ver o mapa 3D do estoque</a>
        <button class="sec" data-a="historico" style="width:100%">Histórico</button></div>`);
      v.desenhar = () => {
        const q = simples($('aBusca').value), ts = q.split(' ').filter(Boolean), duv = lista.filter(x => x.duvida).length;
        $('aFora').hidden = !!q;
        $('aMapa').innerHTML = `${duv ? `<button class="perigo" data-a="duvidas" style="width:100%;margin-bottom:12px">${plural(duv, 'endereço para conferir', 'endereços para conferir')}</button>` : ''}
          <div class="a-mapa"><b></b>${[1, 2, 3, 4].map(a => `<b style="text-align:center">AP${a}<small>${PONTO[a]}</small></b>`).join('')}
          ${[8, 7, 6, 5, 4, 3, 2, 1, 0].flatMap(r => ['E', 'D'].map(l => PIQUES.filter(c => ruaDe(c) === r && ladoDe(c) === l))).filter(cs => cs.length).map(cs => `<b>Rua ${ruaDe(cs[0])}<small>${LADO[ladoDe(cs[0])]}</small></b>` + cs.map(c => { const n = lista.filter(x => x.pique === c).length; return `<button data-a="pique" data-pique="${c}" class="${n ? 'tem' : ''}" aria-label="${nomePique(c)}">${n ? plural(n, 'ref.', 'refs.') : 'vazio'}</button>`; }).join('')).join('')}</div>`;
        if (!q) { $('aAchou').innerHTML = ''; return; }
        const achou = lista.filter(x => { const t = simples([x.nome, x.codigo, nomePique(x.pique)].join(' ')); return ts.every(p => t.includes(p)); }), por = {};
        for (const x of achou) (por[x.alvo] = por[x.alvo] || []).push(x);
        $('aAchou').innerHTML = Object.values(por).slice(0, 30).map(xs => `<button class="a-achou" data-a="ver" ${dadosDe(xs[0])}><span>${esc(xs[0].nome)}<small>${todosTam}</small></span><b>${xs.map(x => nomePique(x.pique)).sort().join('<br>')}</b></button>`).join('')
          || `<p class="a-passo">Nenhum endereço guardado com "${esc($('aBusca').value)}".${/^\d{5,}$/.test(q) ? ' Toque em Ir para procurar pelo código no Bling.' : ''}</p>`;
      };
      v.desenhar(); atualizar();
    },
    // Guardar: peça e pique, em qualquer ordem. Começando pelo pique, dá para bipar várias peças seguidas.
    guardar() {
      const v = vista;
      corpo(`<h2 class="a-h">Guardar${v.pique ? ' em ' + nomePique(v.pique) : ''}</h2>
        ${v.peca ? cartao(v.peca) : ''}<p class="a-passo">${v.peca ? 'Agora bipe o pique onde vai ficar.' : v.pique ? 'Bipe uma peça de cada referência que fica aqui. Para trocar de lugar, bipe outro pique.' : 'Bipe a peça, em qualquer tamanho, e depois o pique. Se for guardar várias referências no mesmo pique, bipe o pique primeiro.'}</p>
        ${v.peca && v.ultimo ? `<button class="sec" data-a="mesmoPique" style="width:100%">Usar o mesmo pique: ${nomePique(v.ultimo)}</button>` : ''}
        ${(v.feitos || []).length ? `<h3 class="a-h2">Guardados agora</h3>${v.feitos.map(x => cartao(x, `<br><b>${nomePique(x.pique)}</b>`)).join('')}` : ''}${voltar}`);
    },
    pique() {
      const v = vista;
      v.desenhar = () => {
        const xs = noPique(v.pique);
        corpo(`<h2 class="a-h">${nomePique(v.pique)} <small style="font-size:15px;color:var(--sub)">${v.pique}</small></h2>
          <p class="a-passo">Rua ${ruaDe(v.pique)}, lado ${LADO[ladoDe(v.pique)]}, apartamento ${apDe(v.pique)} (${PONTO[apDe(v.pique)]}).</p>
          <p class="a-passo">${xs.length ? plural(xs.length, 'referência fica', 'referências ficam') + ' aqui.' : 'Nada guardado neste pique.'}</p>
          <button class="prim" data-a="guardarAqui" style="margin-bottom:12px">Guardar aqui</button>
          ${xs.map(x => cartao(x, quemPos(x) + duvida(x), botoes(x))).join('')}
          ${xs.length > 1 ? `<div class="a-tudo"><button class="sec" data-a="moverTudo">Mudar tudo de lugar</button>${eu.corrige ? '<button class="perigo" data-a="removerTudo">Remover tudo</button>' : ''}</div>` : ''}${xs.length ? pedidosCom(xs) : ''}<a class="a-3d" href="mapa/#pique=${v.pique}">Ver no mapa 3D</a>${voltar}`);
        buscarFotos(xs.map(x => x.codigo), () => vista === v && v.desenhar());
      };
      v.desenhar(); atualizar();
    },
    peca() {
      const v = vista, p = v.peca;
      v.desenhar = () => {
        const xs = lista.filter(x => x.alvo === p.alvo).sort(naPosicao);
        corpo(`${cartao(p)}<h3 class="a-h2">Onde fica</h3>
          ${xs.map(x => `<div class="a-peca a-onde"><button data-a="pique" data-pique="${x.pique}">${nomePique(x.pique)}</button><div class="s">Guardado por${quemPos(x)}${duvida(x)}</div>${botoes(x)}</div>`).join('') || '<div class="msg erro">Esta peça ainda não tem endereço.</div>'}
          <button class="prim" data-a="guardarEsta">${xs.length ? 'Guardar em mais um pique' : 'Guardar esta peça'}</button>${pedidosCom([p])}${voltar}`);
      };
      v.desenhar(); buscarFotos([p.codigo], () => vista === v && v.desenhar()); atualizar();
    },
    mover() { const xs = vista.itens; corpo(`<h2 class="a-h">Mudar ${xs.length > 1 ? 'tudo ' : ''}de ${nomePique(xs[0].pique)}</h2>${xs.map(x => cartao(x)).join('')}<p class="a-passo">Bipe o novo pique.</p>${voltar}`); },
    duvidas() {
      const v = vista;
      v.desenhar = () => {
        const xs = lista.filter(x => x.duvida).sort(naPosicao);
        corpo(`<h2 class="a-h">Endereços para conferir</h2><p class="a-passo">Alguém não achou a peça aqui.</p>${xs.map(x => cartao(x, `<br><b>${nomePique(x.pique)}</b>` + duvida(x), botoes(x))).join('') || '<p class="a-passo">Nenhum endereço para conferir.</p>'}${voltar}`);
        buscarFotos(xs.map(x => x.codigo), () => vista === v && v.desenhar());
      };
      v.desenhar(); atualizar();
    },
    async historico() {
      const v = vista; if (v.pessoa === undefined) { v.pessoa = C.sessao().nome; v.grupo = ''; corpo('<div class="vazio">Carregando…</div>'); }
      const j = await pede('historico', { pessoa: v.pessoa }); if (vista !== v) return; if (!j) return corpo(voltar);
      const GRUPOS = { sep: ['Separações', ['separado', 'falta']], ent: ['Entradas', ['guardar']], mov: ['Transferências', ['mover']], out: ['Outros', ['remover', 'duvida']] };
      const hoje = new Date().toDateString(), doDia = j.historico.filter(x => new Date(x.quando).toDateString() === hoje);
      const conta = (g, t) => `<div><b>${doDia.filter(x => x.tipo === t).length}</b><span>${g}</span></div>`;
      v.desenhar = () => {
        const h = v.grupo ? j.historico.filter(x => GRUPOS[v.grupo][1].includes(x.tipo)) : j.historico;
        corpo(`<h2 class="a-h">Histórico</h2>
          <select id="aPessoa" aria-label="De quem">${[...new Set([v.pessoa, C.sessao().nome, ...j.pessoas, ''])].map(p => `<option value="${esc(p)}"${p === v.pessoa ? ' selected' : ''}>${esc(p || 'Todas as pessoas')}</option>`).join('')}</select>
          <h3 class="a-h2">Hoje</h3><div class="a-hoje">${conta('separações', 'separado')}${conta('entradas', 'guardar')}${conta('transferências', 'mover')}</div>
          <div class="a-grupos">${[['', ['Tudo']], ...Object.entries(GRUPOS)].map(([g, [t]]) => `<button data-a="grupo" data-grupo="${g}" class="${g === v.grupo ? 'prim' : 'sec'}">${t}</button>`).join('')}</div>
          ${h.map(linhaHist).join('') || '<p class="a-passo">Nada registrado ainda.</p>'}${voltar}`);
      };
      v.desenhar();
    }
  };

  // acha a peça no Bling pelo código bipado; com dois parecidos, a pessoa escolhe
  async function acharPeca(codigo) {
    if (fresco(codigo)) return prods[codigo];
    if (trabalhando) return null;
    trabalhando = true; msg('Procurando a peça…', 'info');
    let j; try { for (let i = 0; i < 3; i++) { j = await api('produtos', { codigos: [codigo] }); if (!j.ocupado) break; } } catch (e) { j = { erro: 'Sem conexão com o armazém. Bipe de novo.' }; } finally { trabalhando = false; }
    msg('');
    let p = (j.produtos || [])[0];
    if (!p && (j.parecidos || []).length) { p = j.parecidos[await C.pergunta('Qual é a peça?', 'Há mais de um cadastro com este código, com e sem zero no início.', [...j.parecidos.map(x => `${x.codigo}: ${x.nome}`), 'Cancelar'])]; if (!p) return null; }
    if (p) { lembra([p]); return p; }
    C.som('erro'); msg(j.ocupado ? 'O Bling está ocupado. Bipe a peça de novo.' : j.erro); return null;
  }
  // grava e atualiza a lista; a chave fica na tela, então tentar de novo não registra duas vezes
  async function gravar(acao, x, pique, extra = {}) {
    const v = vista, id = [acao, x.alvo, pique, extra.de].join(); if (v.id !== id) { v.id = id; v.chave = novaChave(); }
    const j = await pede(acao, { alvo: x.alvo, nomePeca: x.nome, codigo: x.codigo, pique, chave: v.chave, ...extra });
    if (j) { lista = j.enderecos; v.id = ''; }
    return j;
  }
  // a mesma ação em cada referência; se a internet cair no meio, tentar de novo pega só as que faltaram
  async function gravarTodas(acao, xs, pique, extra) {
    for (const x of xs) if (acha(x) && !await gravar(acao, x, pique, extra)) return false;
    return true;
  }
  async function guardarEm(peca, pique) {
    const v = vista, la = lista.filter(x => x.alvo === peca.alvo), nomeP = peca.nome;
    let de = '';
    if (la.length && !la.some(x => x.pique === pique)) {
      const n = await C.pergunta('Esta peça já tem endereço', `${nomeP} já fica em ${la.map(x => nomePique(x.pique)).join(', ')}.`, la.length === 1 ? [`Mudou para ${nomePique(pique)}`, 'Fica nos dois', 'Cancelar'] : ['Fica aqui também', 'Cancelar']);
      if (vista !== v) return;
      if (n < 0 || n === (la.length === 1 ? 2 : 1)) { v.peca = null; return VISTAS.guardar(); }
      if (la.length === 1 && n === 0) de = la[0].pique;
    }
    const j = await gravar('guardar', peca, pique, { de }); if (!j || vista !== v) return;
    C.som('fim'); v.feitos = [{ ...peca, pique }, ...(v.feitos || []).filter(x => x.alvo !== peca.alvo || (!de && x.pique !== pique))].slice(0, 20); v.peca = null; v.ultimo = pique; VISTAS.guardar();
    msg(`${nomeP}: todos os tamanhos em ${j.nome}.`, 'info'); window.scrollTo(0, 0); C.focaScan();
  }

  // o bip chega aqui primeiro; true = era do Armazém ou da separação por endereço
  function bipar(codigo) {
    if (ligada('tRota') && rota) { biparRota(codigo); return true; }
    if (!ligada('tArm') || !vista) return false;
    if (trabalhando) return true;
    msg('');
    const v = vista, pq = ehPique(codigo), nao = t => { C.som('erro'); msg(t); };
    if (antiga(codigo)) return nao('Esta é a etiqueta antiga do pique. Bipe a nova, de 3 números, com o lado da rua.'), true;
    if (v.nome === 'guardar') {
      if (pq && v.peca) guardarEm(v.peca, codigo);
      else if (pq) { v.pique = codigo; C.som('ok'); VISTAS.guardar(); }
      else acharPeca(codigo).then(p => { if (!p || vista !== v) return; if (v.pique) return guardarEm(p, v.pique); C.som('ok'); v.peca = p; VISTAS.guardar(); C.focaScan(); });
    } else if (v.nome === 'mover') {
      if (!pq || codigo === v.itens[0].pique) return nao('Bipe a etiqueta do novo pique.'), true;
      gravarTodas('guardar', v.itens, codigo, { de: v.itens[0].pique }).then(ok => { if (ok && vista === v) { C.som('fim'); abrir('pique', { pique: codigo }); msg(`${v.itens.length > 1 ? 'Tudo' : v.itens[0].nome} agora em ${nomePique(codigo)}.`, 'info'); } });
    } else if (pq) { C.som('ok'); abrir('pique', { pique: codigo }); }
    else acharPeca(codigo).then(p => { if (p && vista === v) { C.som('ok'); abrir('peca', { peca: p }); } });
    return true;
  }

  $('aCorpo').addEventListener('change', e => { if (e.target.id === 'aPessoa' && vista) { vista.pessoa = e.target.value; VISTAS.historico(); } });
  $('aCorpo').addEventListener('input', e => { if (e.target.id === 'aBusca' && vista) vista.desenhar(); });
  $('aCorpo').addEventListener('keydown', e => { if (e.target.id === 'aBusca' && e.key === 'Enter') { e.preventDefault(); const c = e.target.value.trim(); if (/^\d{3,}$/.test(c)) bipar(c); else e.target.blur(); } });
  $('aCorpo').addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b || trabalhando) return;
    const { a, pique } = b.dataset, v = vista, x = acha(b.dataset);
    if (['inicio', 'guardar', 'duvidas', 'historico'].includes(a)) abrir(a);
    else if (a === 'grupo') { v.grupo = b.dataset.grupo; v.desenhar(); }
    else if (a === 'pique') abrir('pique', { pique });
    else if (a === 'guardarAqui') abrir('guardar', { pique: v.pique });
    else if (a === 'guardarEsta') abrir('guardar', { peca: v.peca });
    else if (a === 'mesmoPique') guardarEm(v.peca, v.ultimo);
    else if (a === 'moverTudo') abrir('mover', { itens: noPique(v.pique) });
    else if (a === 'removerTudo') {
      const xs = noPique(v.pique);
      if (await C.pergunta(`Remover tudo de ${nomePique(v.pique)}?`, `${xs.map(y => y.nome).join('; ')}. ${plural(xs.length, 'referência deixa', 'referências deixam')} de ficar aqui. O estoque não muda.`, ['Remover tudo', 'Cancelar']) === 0 && vista === v && await gravarTodas('remover', xs, v.pique) && vista === v) { C.som('ok'); v.desenhar(); }
    }
    else if (!x) return;
    else if (a === 'ver') abrir('peca', { peca: comoPeca(x) });
    else if (a === 'mover') abrir('mover', { itens: [x] });
    else if (a === 'aqui') { if (await gravar('guardar', x, pique) && vista === v) { C.som('ok'); v.desenhar(); } }
    else if (a === 'remover') { if (await C.pergunta(`Remover de ${nomePique(pique)}?`, `${x.nome} deixa de ficar aqui, em todos os tamanhos. O estoque não muda.`, ['Remover', 'Cancelar']) === 0 && vista === v && await gravar('remover', x, pique) && vista === v) { C.som('ok'); v.desenhar(); } }
  });

  $('abas').addEventListener('click', e => { const b = e.target.closest('button'); if (b && b.dataset.aba === 'inv') location.href = 'inventario/'; else if (b) b.dataset.aba === 'arm' ? abrir('inicio') : C.abrirLista(b.dataset.aba === 'blend' ? 'blend' : 'geral'); });

  // pergunta uma vez por login se o armazém está ligado; sem resposta boa, as abas não aparecem
  let quem = '';
  // quem volta do mapa 3D cai direto na aba, ou no pique que estava vendo
  function doMapa() {
    const [, aba, c] = location.hash.match(/^#(armazem|pique=(\d{3}))$/) || []; if (!aba) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (ehPique(c)) abrir('pique', { pique: c }); else abrir('inicio');
  }
  async function ligar() {
    const s = C.sessao(); if (!s || (eu && quem === s.nome)) return;
    eu = null; quem = s.nome;
    try { const j = await api('entrar', {}, 10000); if (j.ok && C.sessao() && C.sessao().nome === s.nome) { eu = j; if (ligada('tLista')) { tela('tLista'); doMapa(); } enviarFila(); } else quem = ''; } catch (e) { quem = ''; }
  }
  function tela(id) {
    if (id === 'tEntrar') { eu = null; rota = null; quem = ''; vista = null; lista = []; }
    if (id !== 'tArm') vista = null;
    const abas = !!eu && (id === 'tLista' || id === 'tArm');
    $('abas').hidden = !abas; document.body.classList.toggle('com-abas', abas);
    for (const b of $('abas').children) b.classList.toggle('on', b.dataset.aba === (id === 'tArm' ? 'arm' : C.canal() === 'blend' ? 'blend' : 'sep'));
    if (id === 'tArm' || id === 'tRota') { $('fScan').hidden = false; $('btConcluir').hidden = true; }
    $('iScan').placeholder = id === 'tArm' ? 'Peça ou pique' : 'Bipe a peça';
  }
  return { tela, bipar, bipou, abrirRota, usaBarra: () => ligada('tArm') || ligada('tRota'),
    naLista: () => { rota = null; ligar(); },
    concluiu: p => { const r = rota && Number(rota.pedidoId) === Number(p.id); rota = null; return !!r; },
    ocupado: () => fila.length > 0 || trabalhando || !!rota || (ligada('tArm') && !!vista && vista.nome !== 'inicio') };
};
