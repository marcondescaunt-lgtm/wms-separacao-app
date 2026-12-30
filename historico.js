// Data e hora de cada pedido (separado, etiqueta na Zebra, conferido) e se a etiqueta já foi impressa (30/12, Marcondes).
// Usado pela separação (index.html) e pelo painel de etiquetas (etiquetas/). Só lê: fluxo "WMS: histórico do pedido" no n8n, que não toca no Bling.
// "Impressa" = o computador da Zebra aceitou a etiqueta. A saída para a coleta não é registrada, então nada aqui diz "enviado".
window.Historico = (() => {
  const API = 'https://n8n.54-207-61-229.sslip.io/webhook/wms-historico';
  // sempre no horário do Brasil, mesmo se o relógio do aparelho estiver em outro fuso
  const parte = (iso, o) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', ...o });
  const quando = iso => `${parte(iso, { day: '2-digit', month: '2-digit' })} às ${parte(iso, { hour: '2-digit', minute: '2-digit' })}`;
  async function buscar(sessao) {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ nome: sessao.nome, pin: sessao.pin }) });
    const j = await r.json().catch(() => null);
    if (!j) throw new Error('O servidor não respondeu direito (HTTP ' + r.status + ').');
    if (!j.ok) throw new Error(j.erro || 'Não deu para ler o histórico.');
    return j.pedidos;
  }
  // tipo: ok (impressa) | aviso (duas ou mais, ou não dá para saber) | nao
  function etiqueta(h) {
    const v = (h && h.impressas) || [], n = v.length;
    if (n > 1) return { tipo: 'aviso', curto: `Impressa ${n} vezes`, txt: `Etiqueta impressa ${n} vezes: ${v.map(i => quando(i.em)).join(', ')}` };
    if (n) return { tipo: 'ok', curto: 'Impressa', txt: `Etiqueta impressa em ${quando(v[0].em)}` };
    if (h && h.loja === 'Atacado') return { tipo: 'aviso', curto: 'Fora do sistema', txt: 'Atacado: a nota e a etiqueta ainda saem fora do sistema' };
    switch (h && h.etiqueta) {
      case 'porfora': return { tipo: 'aviso', curto: 'Feita por fora', txt: 'Feito por fora (UpSeller ou à mão): o sistema não viu a etiqueta sair' };
      case 'semregistro': return { tipo: 'aviso', curto: 'Sem registro', txt: 'Sem registro da etiqueta: pode ter saído direto no checkout' };
      case 'fila': return { tipo: 'nao', curto: 'Na fila da Zebra', txt: 'Etiqueta na fila da Zebra, ainda não impressa' };
      case 'erro': return { tipo: 'nao', curto: 'Não imprimiu', txt: 'A etiqueta foi para a fila, mas a Zebra não imprimiu' };
    }
    return { tipo: 'nao', curto: 'Não impressa', txt: 'Etiqueta não impressa pelo nosso sistema' };
  }
  function linhas(h) {
    const l = [];
    if (h.separadoEm) l.push(`Separado em ${quando(h.separadoEm)}${h.separadoPor ? ' por ' + h.separadoPor : ''}`);
    l.push(etiqueta(h).txt);
    if (h.conferidoEm) l.push(`Conferido em ${quando(h.conferidoEm)}${h.conferidoPor ? ' por ' + h.conferidoPor : ''}${h.estacao ? ' no ' + h.estacao : ''}`);
    else if (h.separadoEm && h.loja !== 'Atacado') l.push('Ainda não conferido');
    return l;
  }
  const ultima = h => Math.max(0, ...[h.separadoEm, h.conferidoEm, ...(h.impressas || []).map(i => i.em)].filter(Boolean).map(t => new Date(t).getTime()));
  return { buscar, quando, etiqueta, linhas, ultima };
})();
