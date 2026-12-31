// Conta pura da posição da lista flutuante (ver hooks/useCaixaFlutuante.js).
export function posicaoDaCaixa({ topo, base, altura, janela, vao = 4, margem = 8 }) {
  const embaixo = janela - base - vao - margem;
  const emCima = topo - vao - margem;
  const acima = altura > embaixo && emCima > embaixo;
  const h = Math.max(0, Math.min(altura, acima ? emCima : embaixo));
  return { acima, altura: h, cabe: h >= altura, top: acima ? topo - vao - h : base + vao };
}
