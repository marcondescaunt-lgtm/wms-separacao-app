// Etiqueta de envio que vem em PDF (TikTok Shop / J&T, pelo Bling) desenhada em ZPL para a Zebra (100 x 150 mm, 203 dpi).
// 29/12 (Marcondes): igual à da Caunt, a nota simplificada (DANFE) em cima e o envio embaixo, num adesivo só. Usa o bloco do checkout/etiqueta.js.
// O leitor de PDF (pdf.js) só é baixado na primeira etiqueta.
window.EtiquetaPdf = (() => {
  'use strict';
  const LARG = 800, ALT = 1200, MARGEM = 12;
  // 2,96 pontos por pt deixa cada barra do rastreio J&T com 3 pontos cheios da Zebra (leitura melhor)
  const ESCALA = 2.96;
  const BASE = new URL('vendor/pdfjs/', document.currentScript.src).href; // a mesma tela serve o coletor e o checkout
  let lib = null;
  function carregar() {
    return lib = lib || new Promise((ok, falha) => {
      const s = document.createElement('script');
      s.src = BASE + 'pdf.min.js'; s.onload = () => { pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js'; ok(pdfjsLib); };
      s.onerror = () => { lib = null; s.remove(); falha(new Error('sem conexão para abrir a etiqueta.')); };
      document.head.append(s);
    });
  }
  async function desenhar(pg, escala, dx, dy, larg, alt) {
    const c = document.createElement('canvas'); c.width = larg; c.height = alt;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, larg, alt);
    await pg.render({ canvasContext: g, viewport: pg.getViewport({ scale: escala, offsetX: dx, offsetY: dy }), background: '#fff' }).promise;
    const d = g.getImageData(0, 0, larg, alt).data, preto = new Uint8Array(larg * alt);
    for (let i = 0; i < preto.length; i++) preto[i] = d[4 * i] * 0.299 + d[4 * i + 1] * 0.587 + d[4 * i + 2] * 0.114 < 128 ? 1 : 0;
    return preto;
  }
  function limites(p, larg, alt) {
    let x0 = larg, y0 = alt, x1 = -1, y1 = -1;
    for (let y = 0; y < alt; y++) for (let x = 0; x < larg; x++) if (p[y * larg + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (x1 < 0) throw new Error('a etiqueta veio em branco.');
    return [x0, y0, x1 + 1, y1 + 1];
  }
  // 29/12: a etiqueta inteira num ^GF só, com a compressão ASCII, era aceita pelo Windows e não saiu no papel (58133 e 58300).
  // Agora vai em faixas baixas e em hexadecimal simples, igual aos logos da etiqueta única, que essa Zebra já imprime.
  const FAIXA = 48, HEX = '0123456789ABCDEF';
  function grafico(p, larg, alt, ox = 0, oy = 0) {
    const npl = larg / 8; let out = '';
    for (let y0 = 0; y0 < alt; y0 += FAIXA) {
      const n = Math.min(FAIXA, alt - y0); let hex = '', tem = 0;
      for (let i = y0 * larg, f = (y0 + n) * larg; i < f; i += 4) { const v = (p[i] << 3) | (p[i + 1] << 2) | (p[i + 2] << 1) | p[i + 3]; tem |= v; hex += HEX[v]; }
      if (tem) out += `^FO${ox},${oy + y0}^GFA,${npl * n},${npl * n},${npl},${hex}^FS`;
    }
    return out;
  }
  // ---- etiqueta única: medidas da etiqueta da J&T em pt (página de 298 x 420) ----
  const JT = { x: 21, y: 10.8, l: 249.6, a: 334.8, escala: 2.5 }; // para antes do código da chave, que já está no DANFE
  // os dois códigos do rastreio (sempre 134 módulos), onde passar a régua e a área livre em volta de cada um
  const CODIGOS = [{ deitado: true, regua: 285, de: 22.8, ate: 161, a0: 272, a1: 299 }, { deitado: false, regua: 238, de: 103, ate: 231, a0: 223.5, a1: 251.6 }];
  const MODULOS = 134, FINO = 8;
  // lê os módulos do código no desenho ampliado, para redesenhar cada barra com 2 pontos cheios (senão a redução borra as barras)
  function lerModulos(fino, l, c) {
    const v = [], fixo = Math.round(c.regua * FINO);
    for (let i = Math.round(c.de * FINO); i < c.ate * FINO; i++) v.push(c.deitado ? fino[fixo * l + i] : fino[i * l + fixo]);
    const ini = v.indexOf(1), fim = v.lastIndexOf(1) + 1, m = (fim - ini) / MODULOS;
    if (ini < 0 || m < 0.8 * FINO || m > 1.1 * FINO) return null;
    const bits = Array.from({ length: MODULOS }, (_, k) => v[Math.floor(ini + (k + 0.5) * m)]).join('');
    const PARADA = '1100011101011', virado = [...bits].reverse().join('');
    const certo = b => /^11010(000100|010000|011100)/.test(b) && b.endsWith(PARADA); // começo A, B ou C e fim do Code 128
    return certo(bits) || certo(virado) ? { bits, meio: c.de + (ini + fim) / 2 / FINO } : null;
  }
  async function unica(pg, danfe) {
    const vp = pg.getViewport({ scale: 1 });
    if (Math.abs(vp.width - 298) > 2 || Math.abs(vp.height - 420) > 2) return null;
    const lf = Math.ceil(vp.width * FINO), fino = await desenhar(pg, FINO, 0, 0, lf, Math.ceil(vp.height * FINO));
    const lidos = CODIGOS.map(c => lerModulos(fino, lf, c));
    if (lidos.some(x => !x)) return null;
    const e = JT.escala, larg = Math.ceil(JT.l * e / 8) * 8, alt = Math.round(JT.a * e);
    const p = await desenhar(pg, e, -JT.x * e, -JT.y * e, larg, alt);
    CODIGOS.forEach((c, k) => {
      const eixo = c.deitado ? JT.x : JT.y, outro = c.deitado ? JT.y : JT.x;
      const a0 = Math.round((c.a0 - outro) * e), a1 = Math.round((c.a1 - outro) * e), ini = Math.round((lidos[k].meio - eixo) * e - MODULOS);
      const poe = (i, j, v) => { p[c.deitado ? j * larg + i : i * larg + j] = v; };
      for (let j = a0; j < a1; j++) {
        for (let i = Math.round((c.de - eixo) * e); i < (c.ate - eixo) * e; i++) poe(i, j, 0);
        for (let i = 0; i < MODULOS * 2; i++) poe(ini + i, j, Number(lidos[k].bits[i >> 1]));
      }
    });
    return `^XA^PW${LARG}^LL${ALT}^LH0,0${window.EtiquetaUnica.blocoDanfe(danfe)}${grafico(p, larg, alt, Math.round((LARG - larg) / 2), 334)}^XZ`;
  }
  // danfe (opcional): dados da nota; se a etiqueta não for do modelo conhecido da J&T ou a chave não for a mesma, sai só o envio, como antes
  // rastreio (opcional): se vier, tem que estar escrito na etiqueta; senão ela é de outro pedido
  async function paraZpl(b64, rastreio, danfe) {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') throw new Error('a etiqueta não veio em PDF.');
    const pdfjs = await carregar(), tarefa = pdfjs.getDocument({ data: bytes, isEvalSupported: false }), doc = await tarefa.promise;
    try {
      let texto = '', zpl = '';
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n), vp = pg.getViewport({ scale: 1 }), l = Math.ceil(vp.width * 2), a = Math.ceil(vp.height * 2);
        texto += (await pg.getTextContent()).items.map(i => i.str).join(' ') + ' ';
        const [x0, y0, x1, y1] = limites(await desenhar(pg, 2, 0, 0, l, a), l, a).map(v => v / 2);
        const e = Math.min(ESCALA, (LARG - 2 * MARGEM) / (x1 - x0), (ALT - 2 * MARGEM) / (y1 - y0));
        const dx = Math.round((LARG - (x1 - x0) * e) / 2 - x0 * e), dy = Math.round((ALT - (y1 - y0) * e) / 2 - y0 * e);
        zpl += `^XA^PW${LARG}^LL${ALT}^LH0,0${grafico(await desenhar(pg, e, dx, dy, LARG, ALT), LARG, ALT)}^XZ\n`;
      }
      if (rastreio && !texto.replace(/\s/g, '').includes(String(rastreio))) throw new Error('a etiqueta que veio é de outro pedido. Não imprimi.');
      if (danfe && doc.numPages === 1 && window.EtiquetaUnica && texto.replace(/\s/g, '').includes(danfe.chave)) zpl = await unica(await doc.getPage(1), danfe) || zpl;
      return zpl.trim();
    } finally { tarefa.destroy(); }
  }
  return { paraZpl };
})();
