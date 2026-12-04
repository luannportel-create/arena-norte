// Cliente falso da Anthropic para testes: devolve sempre o mesmo JSON e guarda o último pedido.
export function fakeClient(delay = 0, out) {
  const c = { last: null, beta: { messages: { create: async params => {
    c.last = params;
    if (delay) await new Promise(r => setTimeout(r, delay));
    return out || { stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 600 }, content: [{ type: 'text', text: JSON.stringify({
      titulo: 'Remo confirma volante e mira acesso em 2027', resumo: 'Clube paraense anunciou o reforço nesta quinta-feira.', etiqueta: 'Remo',
      texto: 'Primeiro parágrafo com o fato principal.\n\nSegundo parágrafo com contexto da tabela.\n\nTerceiro parágrafo com o próximo jogo.',
      fatos: ['Remo anunciou um volante', 'Contrato até dezembro de 2027'], conferir: ['Confirmar a duração do contrato'] }) }] };
  } } } };
  return c;
}
