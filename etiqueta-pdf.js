// Etiqueta de envio que vem em PDF (TikTok Shop / J&T, pelo Bling) desenhada em ZPL para a Zebra (100 x 150 mm, 203 dpi).
// O PDF já traz a chave da nota embaixo, então não precisa de DANFE à parte.
// O leitor de PDF (pdf.js) só é baixado na primeira etiqueta.
window.EtiquetaPdf = (() => {
  'use strict';
  const LARG = 800, ALT = 1200, MARGEM = 12;
  // 2,96 pontos por pt deixa cada barra do rastreio J&T com 3 pontos cheios da Zebra (leitura melhor)
  const ESCALA = 2.96;
  let lib = null;
  function carregar() {
    return lib = lib || new Promise((ok, falha) => {
      const s = document.createElement('script');
      s.src = 'vendor/pdfjs/pdf.min.js'; s.onload = () => { pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js'; ok(pdfjsLib); };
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
  // compressão ASCII da Zebra: G..Y = 1 a 19 repetições, g..z = 20 a 400; "," completa com 0, ":" repete a linha
  function vezes(n) { let s = ''; while (n >= 420) { s += 'z'; n -= 400; } if (n >= 20) { s += String.fromCharCode(102 + Math.floor(n / 20)); n %= 20; } if (n) s += String.fromCharCode(70 + n); return s; }
  function grafico(p, larg, alt) {
    const npl = larg / 8; let out = '', antes = null;
    for (let y = 0; y < alt; y++) {
      let hex = '';
      for (let x = 0; x < larg; x += 4) { const i = y * larg + x; hex += ((p[i] << 3) | (p[i + 1] << 2) | (p[i + 2] << 1) | p[i + 3]).toString(16).toUpperCase(); }
      if (hex === antes) { out += ':'; continue; }
      antes = hex;
      const t = hex.replace(/0+$/, '');
      out += t.replace(/(.)\1*/g, (m, c) => m.length > 2 ? vezes(m.length) + c : m) + (t.length < hex.length ? ',' : '');
    }
    return `^GFA,${npl * alt},${npl * alt},${npl},${out}`;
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
        zpl += `^XA^PW${LARG}^LL${ALT}^LH0,0^FO0,0${grafico(await desenhar(pg, e, dx, dy, LARG, ALT), LARG, ALT)}^FS^XZ\n`;
      }
      if (rastreio && !texto.replace(/\s/g, '').includes(String(rastreio))) throw new Error('a etiqueta que veio é de outro pedido. Não imprimi.');
      return zpl.trim();
    } finally { tarefa.destroy(); }
  }
  return { paraZpl };
})();
