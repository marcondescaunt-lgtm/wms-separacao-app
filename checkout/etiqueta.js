// Etiqueta única 10x15 (800 x 1200 pontos na Zebra de 203 dpi):
// DANFE simplificado em cima e a etiqueta da transportadora (ZPL que o Bling devolve) embaixo, reduzida para caber.
// A etiqueta do Bling é reescrita em ZPL: posições, fontes, caixas, códigos de barras e imagens são reduzidos
// na mesma proporção. Códigos de barras continuam com largura de barra inteira, para a leitura não falhar.
(function (raiz) {
  'use strict';
  const LARG = 800, ALT = 1200, DANFE_ALT = 330;

  // ---------- imagens ^GF (logos e ícones da etiqueta) ----------
  const HEX = '0123456789ABCDEF';
  function contagem(c) {
    const k = c.charCodeAt(0);
    if (k >= 71 && k <= 89) return k - 70;          // G..Y = 1..19
    if (k >= 103 && k <= 122) return (k - 102) * 20; // g..z = 20..400
    return 0;
  }
  async function inflar(bytes) {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate');
      const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(buf);
    }
    return new Uint8Array(require('zlib').inflateSync(Buffer.from(bytes)));
  }
  const b64 = s => typeof atob !== 'undefined' ? Uint8Array.from(atob(s), c => c.charCodeAt(0)) : new Uint8Array(Buffer.from(s, 'base64'));
  // devolve as linhas da imagem como bytes (1 = ponto preto)
  async function lerGF(total, porLinha, dados) {
    const linhas = Math.round(total / porLinha);
    const out = new Uint8Array(linhas * porLinha);
    dados = dados.trim();
    if (/^:(Z64|B64):/.test(dados)) {
      const corpo = dados.slice(5).split(':')[0];
      let bytes = b64(corpo);
      if (dados.startsWith(':Z64:')) bytes = await inflar(bytes);
      out.set(bytes.subarray(0, out.length));
      return { linhas, porLinha, out };
    }
    // hexadecimal com a compressão ASCII da Zebra
    let lin = 0, col = 0, nib = [], ant = null;
    const linhaHex = porLinha * 2;
    let atual = [];
    const fecha = (preenche) => {
      while (atual.length < linhaHex) atual.push(preenche);
      for (let i = 0; i < porLinha && lin < linhas; i++) out[lin * porLinha + i] = (HEX.indexOf(atual[2 * i]) << 4) | HEX.indexOf(atual[2 * i + 1]);
      ant = atual; atual = []; lin++;
    };
    let rep = 0;
    for (let i = 0; i < dados.length && lin < linhas; i++) {
      const c = dados[i];
      const n = contagem(c);
      if (n) { rep += n; continue; }
      if (c === ',') { fecha('0'); rep = 0; continue; }
      if (c === '!') { fecha('F'); rep = 0; continue; }
      if (c === ':') { atual = (ant || []).slice(); fecha('0'); rep = 0; continue; }
      const C = c.toUpperCase();
      if (HEX.indexOf(C) < 0) continue;
      const vezes = rep || 1; rep = 0;
      for (let v = 0; v < vezes; v++) { atual.push(C); if (atual.length === linhaHex) fecha('0'); }
    }
    if (atual.length && lin < linhas) fecha('0');
    return { linhas, porLinha, out };
  }
  function escalarGF(img, f) {
    const larg = img.porLinha * 8, alt = img.linhas;
    const nl = Math.max(1, Math.round(larg * f)), na = Math.max(1, Math.round(alt * f));
    const npl = Math.ceil(nl / 8);
    const out = new Uint8Array(npl * na);
    for (let y = 0; y < na; y++) {
      const sy = Math.min(alt - 1, Math.floor(y / f));
      for (let x = 0; x < nl; x++) {
        const sx = Math.min(larg - 1, Math.floor(x / f));
        if (img.out[sy * img.porLinha + (sx >> 3)] & (0x80 >> (sx & 7))) out[y * npl + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    let hex = '';
    for (const b of out) hex += HEX[b >> 4] + HEX[b & 15];
    return `^GFA,${out.length},${out.length},${npl},${hex}`;
  }

  // ---------- reescrever a etiqueta da transportadora em escala menor ----------
  function separarComandos(zpl) {
    const cmds = [];
    // ^FD vai até ^FS (o texto pode ter ^ só escapado); ^GF tem dados longos
    let i = 0;
    while (i < zpl.length) {
      const c = zpl[i];
      if (c !== '^' && c !== '~') { i++; continue; }
      let j = i + 1;
      while (j < zpl.length && zpl[j] !== '^' && zpl[j] !== '~') j++;
      const bruto = zpl.slice(i, j);
      if (/^\^F[DV]/.test(bruto)) {
        const fim = zpl.indexOf('^FS', i);
        const k = fim < 0 ? zpl.length : fim;
        cmds.push(zpl.slice(i, k)); i = k; continue;
      }
      cmds.push(bruto); i = j;
    }
    return cmds;
  }
  const num = v => (v === '' || v === undefined || isNaN(Number(v))) ? null : Number(v);
  const esc = (v, f, min = 0) => { const n = num(v); return n === null ? v : String(Math.max(min, Math.round(n * f))); };

  // Correções no ZPL do Bling antes de reduzir:
  // - "Pedido: 19113613656349" (número longo da Shopify) passava por cima do "Contrato:": estreita a fonte para caber à esquerda
  function ajustarBling(zpl) {
    return zpl.replace(/(\^A0[NRIB]?,)(\d+),(\d+)((?:\^FB[^\^]*)?(?:\^FH\\?)?\^FD)(Pedido: [^\^]*)/g, (t, a, h, w, meio, txt) => {
      const max = 215; // pontos livres até onde começa o "Contrato:" centralizado
      const larg = Math.floor(max / (txt.length * 0.56));
      return larg < Number(w) ? `${a}${h},${Math.max(14, larg)}${meio}${txt}` : t;
    });
  }

  async function reduzir(zpl, f, ox, oy) {
    zpl = ajustarBling(zpl);
    const out = [];
    let fonteCod = '0';
    for (const cmd of separarComandos(zpl)) {
      const cab = cmd.slice(0, 3).toUpperCase();
      const p = cmd.slice(3).split(',');
      if (/^\^(XA|XZ|PW|LL|LS|LT|JU|PO|PM|ML|MN)$/.test(cab) || /^~(TA|JS|SD|JC|JR|JA)$/.test(cab)) continue;
      if (cab === '^LH') { out.push(`^LH${Math.round(ox + (num(p[0]) || 0) * f)},${Math.round(oy + (num(p[1]) || 0) * f)}`); continue; }
      if (cab === '^FO' || cab === '^FT') { out.push(cab + [esc(p[0], f), esc(p[1], f), ...p.slice(2)].join(',')); continue; }
      if (cab === '^FB') { out.push(cab + [esc(p[0], f, 1), p[1], esc(p[2], f), ...p.slice(3)].join(',')); continue; }
      if (cab === '^GB') { out.push(cab + [esc(p[0], f, 1), esc(p[1], f, 1), esc(p[2], f, 1), ...p.slice(3)].join(',')); continue; }
      if (cab === '^GC' || cab === '^GE') { out.push(cab + p.map((v, k) => k < 3 ? esc(v, f, 1) : v).join(',')); continue; }
      if (cab === '^BY') { out.push(cab + [esc(p[0], f, 1), p[1], esc(p[2], f, 1), ...p.slice(3)].join(',')); continue; }
      if (cab === '^BX' || cab === '^BQ') {
        const k = cab === '^BX' ? 1 : 2;
        out.push(cab + p.map((v, i) => i === k ? esc(v, f, 1) : v).join(',')); continue;
      }
      if (/^\^B[0-9A-Z]$/.test(cab)) { out.push(cab + p.map((v, i) => i === 1 ? esc(v, f, 1) : v).join(',')); continue; }
      if (cab === '^CF') { out.push(cab + [p[0], esc(p[1], f, 1), esc(p[2], f, 1)].join(',')); continue; }
      if (/^\^A[0-9A-Z@]$/.test(cab) || cmd.slice(0, 2) === '^A') {
        // ^A0N,h,w  (fonte 0 escalável); ^A@ usa nome de fonte no fim
        const resto = cmd.slice(2); const m = resto.match(/^([0-9A-Z@])([NRIB])?,?(\d*),?(\d*)(.*)$/);
        if (m) { fonteCod = m[1]; out.push(`^A${m[1]}${m[2] || 'N'},${esc(m[3], f, 1) || ''},${esc(m[4], f, 1) || ''}${m[5] || ''}`); continue; }
      }
      if (cab === '^GF') {
        const q = cmd.slice(3).split(',');
        if ((q[0] || 'A') === 'A') {
          const img = await lerGF(Number(q[2]), Number(q[3]), q.slice(4).join(','));
          out.push(escalarGF(img, f)); continue;
        }
      }
      out.push(cmd);
    }
    return out.join('');
  }

  // ---------- DANFE simplificado (etiqueta) ----------
  const so = s => String(s || '').replace(/\D/g, '');
  const limpa = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\^~\\]/g, ' ').trim();
  const doc = d => { d = so(d); return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d; };
  const dataBr = s => { const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(s || ''); };
  const moeda = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  // d.pedido (opcional): código de barras com o nº do pedido, para o conferente bipar a etiqueta e abrir o pedido no checkout
  function codigoPedido(n) {
    n = so(n);
    if (!n) return '';
    return `^FO594,48^BY2,3,52^BCN,52,N,N,N,A^FD${n}^FS^FO560,104^FB232,1,0,C^A0N,26,26^FDPEDIDO ${n}^FS`;
  }
  function blocoDanfe(d) {
    const ch = so(d.chave);
    const t = (x, y, h, txt, extra = '') => `^FO${x},${y}^A0N,${h},${h}${extra}^FD${limpa(txt)}^FS`;
    return [
      '^FO8,8^GB784,' + (DANFE_ALT - 12) + ',2^FS',
      t(20, 18, 26, 'DANFE SIMPLIFICADO - ETIQUETA'),
      t(560, 18, 26, (d.tipo === '0' ? '0-ENTRADA' : '1-SAIDA')),
      codigoPedido(d.pedido),
      t(20, 50, 22, `${d.emitNome}`.slice(0, d.pedido ? 44 : 52)),
      t(20, 76, 20, `CNPJ ${doc(d.emitCnpj)}   IE ${d.emitIe || ''}   UF ${d.emitUf || ''}`),
      t(20, 104, 24, `NF-e ${d.numero}  Serie ${d.serie}  Emissao ${dataBr(d.emissao)}`),
      `^FO40,134^BY2,3,64^BCN,64,N,N,N^FD>;${ch}^FS`,
      t(20, 204, 19, 'Chave: ' + ch.replace(/(\d{4})(?=\d)/g, '$1 ')),
      t(20, 228, 19, `Protocolo ${d.protocolo || '-'}  ${dataBr(d.dataProtocolo)}`),
      t(20, 256, 21, `Dest.: ${d.destNome}`.slice(0, 56)),
      t(20, 284, 20, `CPF/CNPJ ${doc(d.destDoc)}   UF ${d.destUf || ''}`),
      t(520, 284, 22, `Total ${moeda(d.valor)}`)
    ].join('');
  }

  // ---------- montar ----------
  async function montarEtiquetaUnica(zplBling, danfe) {
    const etiquetas = String(zplBling || '').split(/\^XZ/i).map(s => s.trim()).filter(s => s.includes('^XA') || s.includes('^FD'));
    const saida = [];
    for (const e of etiquetas) {
      const pw = Number((e.match(/\^PW(\d+)/) || [])[1]) || LARG;
      const ll = Number((e.match(/\^LL(\d+)/) || [])[1]) || 1200;
      const livre = ALT - DANFE_ALT - 6 - 28; // folga no fim: a Zebra cortava a última linha do remetente
      const f = Math.min(LARG / pw, livre / ll, 1);
      const ox = Math.round((LARG - pw * f) / 2), oy = DANFE_ALT + 4;
      const corpo = await reduzir(e, f, ox, oy);
      saida.push(`^XA^PW${LARG}^LL${ALT}^LH0,0${blocoDanfe(danfe)}^LH${ox},${oy}${corpo}^XZ`);
    }
    return saida.join('\n');
  }

  // Mercado Livre: a etiqueta do Mercado Envios não sai pela API; imprime só o DANFE simplificado.
  function montarSoDanfe(danfe) {
    return `^XA^PW${LARG}^LL${ALT}^LH0,0${blocoDanfe(danfe)}^XZ`;
  }

  const api = { montarEtiquetaUnica, montarSoDanfe, blocoDanfe, reduzir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.EtiquetaUnica = api;
})(typeof window !== 'undefined' ? window : globalThis);
