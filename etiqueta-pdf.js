// Etiqueta de envio que vem em PDF (TikTok Shop / J&T, pelo Bling) desenhada em ZPL para a Zebra (100 x 150 mm, 203 dpi).
// O PDF já traz a chave da nota embaixo, então não precisa de DANFE à parte.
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
  function grafico(p, larg, alt) {
    const npl = larg / 8; let out = '';
    for (let y0 = 0; y0 < alt; y0 += FAIXA) {
      const n = Math.min(FAIXA, alt - y0); let hex = '', tem = 0;
      for (let i = y0 * larg, f = (y0 + n) * larg; i < f; i += 4) { const v = (p[i] << 3) | (p[i + 1] << 2) | (p[i + 2] << 1) | p[i + 3]; tem |= v; hex += HEX[v]; }
      if (tem) out += `^FO0,${y0}^GFA,${npl * n},${npl * n},${npl},${hex}^FS`;
    }
    return out;
  }
  // rastreio (opcional): se vier, tem que estar escrito na etiqueta; senão ela é de outro pedido
  async function paraZpl(b64, rastreio) {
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
      return zpl.trim();
    } finally { tarefa.destroy(); }
  }
  return { paraZpl };
})();
