// Mantém a tela na versão publicada: quando o GitHub Pages publica uma tela nova, a página se recarrega sozinha,
// mas só com a pessoa parada (cada tela diz quando pode). A versão é a data de publicação do próprio arquivo
// (cabeçalho Last-Modified), então não há número de versão para lembrar de mudar.
window.manterAtualizada = function (podeRecarregar, aoSaber) {
  const minha = Date.parse(document.lastModified) || Date.now();
  const pagina = location.pathname + location.search;
  let nova = 0, vendo = false, depois = null;
  const hora = t => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  aoSaber && aoSaber(hora(minha));
  // já recarregou por esta versão há pouco e ainda veio a antiga: espera, para não ficar recarregando sem parar
  const tentouAgora = () => { try { const [v, t] = (sessionStorage.getItem('versao_tentada') || '').split('|').map(Number); return v === nova && Date.now() - t < 3 * 60e3; } catch (e) { return false; } };
  async function ver() {
    if (vendo) return;
    vendo = true;
    try {
      if (!nova) {
        const r = await fetch(pagina, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(15000) });
        const t = r.ok ? Date.parse(r.headers.get('last-modified')) : 0;
        if (t > minha + 1500) nova = t;
      }
      if (!nova || tentouAgora()) return;
      if (!podeRecarregar()) { clearTimeout(depois); depois = setTimeout(ver, 3e3); return; } // ocupado agora: olha de novo logo
      // troca a cópia guardada no aparelho antes de recarregar
      const r = await fetch(pagina, { cache: 'reload', signal: AbortSignal.timeout(20000) });
      if (!r.ok) return;
      await r.text();
      if (!podeRecarregar()) return;
      try { sessionStorage.setItem('versao_tentada', nova + '|' + Date.now()); } catch (e) { return; }
      location.reload();
    } catch (e) {} finally { vendo = false; }
  }
  ver();
  setInterval(ver, 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ver(); });
  window.addEventListener('pageshow', e => { if (e.persisted) ver(); });
};
