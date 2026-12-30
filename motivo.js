// Por que a etiqueta não saiu e o que fazer, em palavras simples, no próprio celular (30/12, Marcondes).
// Recebe o recado técnico (n8n, Bling, SEFAZ, fila da Zebra) e devolve { txt: o problema, fazer: o próximo passo }.
// Nunca diz que o papel saiu: o sistema só sabe que a etiqueta foi para a impressora.
window.Motivo = (() => {
  const CHECKOUT = 'No Checkout 1, abra o programa Checkout Caunt e entre com seu nome.';
  const SOZINHA = 'Deixe as peças separadas. A etiqueta sai sozinha no Checkout 1 quando ficar pronta.';
  // código que o fluxo da Blend manda junto com pronta:false
  const BLEND = {
    sem_nota: { txt: 'O pedido ainda não tem nota fiscal no Bling.', fazer: 'Avise quem emite as notas da Blend. ' + SOZINHA },
    tiktok: { txt: 'A nota já existe, mas o TikTok ainda não liberou a etiqueta.', fazer: SOZINHA + ' Se passar de 15 minutos, a nota pode não ter chegado ao TikTok: avise o Marcondes.' },
    upseller: { txt: 'A nota deste pedido é da Rei das Calças, feita no UpSeller, e ainda não apareceu aqui.', fazer: 'Veja no UpSeller, em Para Emitir. ' + SOZINHA },
    bling: { txt: 'O TikTok já liberou, mas o Bling ainda não entregou a etiqueta.', fazer: SOZINHA },
  };
  const OCUPADO = { txt: 'O Bling está ocupado agora.', fazer: 'Espere 1 minuto e toque em Tentar de novo.' };
  const REGRAS = [
    [/^(expirou|.*mais de 30 min na fila|.*ficou fechado)/i, () => ({ txt: 'A etiqueta venceu na fila: o Checkout 1 ficou mais de 30 minutos fechado ou sem ninguém logado.', fazer: CHECKOUT + ' Depois toque em Tentar de novo.' })],
    [/^zebra:/i, t => ({ txt: 'A impressora Zebra deu erro' + (t.slice(6).trim() ? ` (${t.slice(6).trim().slice(0, 120)})` : '') + '.', fazer: 'Veja se a Zebra está ligada, com etiqueta e com a tampa fechada. Depois toque em Tentar de novo.' })],
    [/fetch|network|abort|timed|sem conexão|servidor não respondeu/i, () => ({ txt: 'O celular ficou sem internet ou o servidor não respondeu.', fazer: 'Confira o Wi-Fi e toque em Tentar de novo.' })],
    [/ocupado|limite de consultas/i, () => OCUPADO],
    [/cancelad/i, () => ({ txt: 'O pedido ou a nota pode estar cancelado no Bling.', fazer: 'NÃO despache. Guarde as peças e avise o Marcondes.', detalhe: true })],
    [/Uber/i, () => ({ txt: 'O valor do Uber está só na observação, não no frete do pedido.', fazer: 'Avise o Marcondes para pôr o valor no frete do pedido no Bling.' })],
    [/sem logística/i, () => ({ txt: 'O pedido está sem transportadora no Bling.', fazer: 'Avise o Marcondes para acertar o frete do pedido no Bling.' })],
    [/Não emiti a nota do pedido [^:]*: .*Correios/i, t => ({ txt: 'Falta ou está errado no pedido: ' + t.replace(/^.*?: /, '').replace(/\. Os Correios[\s\S]*$/, '') + '.', fazer: 'Separe o pacote e avise o Marcondes para corrigir o endereço no Bling.' })],
    [/SEFAZ ainda não autorizou/i, () => ({ txt: 'A SEFAZ ainda não autorizou a nota.', fazer: 'Espere 1 minuto e toque em Tentar de novo. Não sai segunda nota.' })],
    [/não aceitou a NF|não gerou a NF|não está autorizada|denegada|bloqueada/i, () => ({ txt: 'A nota fiscal foi recusada.', fazer: 'Deixe o pacote separado e avise o Marcondes.', detalhe: true })],
    [/já foi conferido/i, () => ({ txt: 'O pedido já foi conferido no checkout.', fazer: 'Se faltou a etiqueta, peça no checkout, em Já embalados.' })],
    [/etiqueta (de envio )?ainda não (saiu|está)/i, () => ({ txt: 'A nota saiu, mas a etiqueta de envio ainda não foi liberada no Bling.', fazer: 'Espere alguns minutos e toque em Tentar de novo. Não sai segunda nota.' })],
    [/não carregou inteira/i, () => ({ txt: 'A tela não carregou inteira.', fazer: 'Feche o app, abra de novo e toque em Tentar de novo.' })],
  ];
  function de(recado, codigo) {
    if (BLEND[codigo]) return { ...BLEND[codigo] };
    const t = String(recado || '').trim(), r = REGRAS.find(([re]) => re.test(t));
    if (!r) return { txt: t ? 'A etiqueta não saiu: ' + t : 'A etiqueta não saiu.', fazer: 'Toque em Tentar de novo. Se repetir, avise o Marcondes.' };
    const m = r[1](t);
    return { txt: m.txt + (m.detalhe ? ` Recado do sistema: ${t.slice(0, 200)}` : ''), fazer: m.fazer };
  }
  // pedido do histórico sem aviso guardado neste celular (ex.: separado em outro aparelho); null = nada a explicar
  function doHistorico(h, blend) {
    if (!h || (h.impressas || []).length || h.loja === 'Atacado' || h.conferidoEm) return null;
    if (h.etiqueta === 'fila') return { txt: 'Está na fila da impressora.', fazer: 'Se demorar mais de 1 minuto: ' + CHECKOUT };
    if (h.etiqueta === 'erro') return { txt: 'Foi para a fila, mas a Zebra não imprimiu.', fazer: 'Veja se o Checkout 1 está aberto e se a Zebra está ligada e com etiqueta. ' + (blend ? 'Depois toque em Imprimir etiqueta.' : 'Depois abra o pedido no checkout.') };
    if (h.etiqueta && h.etiqueta !== 'nao') return null;
    if (!h.separadoEm || Date.now() - new Date(h.separadoEm) < 3 * 60e3) return null; // ainda pode estar saindo
    return blend ? { txt: '', fazer: 'Toque em Imprimir etiqueta: ela sai, ou o motivo aparece aqui.' } : { txt: '', fazer: 'Abra o pedido no checkout: a nota e a etiqueta saem por lá, ou o motivo aparece.' };
  }
  return { de, doHistorico };
})();
