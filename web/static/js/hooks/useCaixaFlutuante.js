// Lista que abre a partir de um campo (tags do contato) sem ser cortada pela área que rola em volta dela: fica presa à TELA
// (`position: fixed`), abre para cima quando não cabe embaixo e, sem espaço dos dois
// lados, encolhe e rola por dentro. Acompanha a rolagem e o tamanho da janela.
//
// uso: const caixaRef = useCaixaFlutuante(ancoraRef, aberta);
//      html`<div ref=${ancoraRef}>campo…${aberta ? html`<div ref=${caixaRef}>…</div>` : null}</div>`
import { useLayoutEffect, useRef } from 'preact/hooks';
import { posicaoDaCaixa } from '../services/caixaFlutuante.js';

export function useCaixaFlutuante(ancoraRef, aberta) {
  const caixaRef = useRef(null);
  useLayoutEffect(() => {
    const el = caixaRef.current; const ancora = ancoraRef.current;
    if (!aberta || !el || !ancora) return undefined;
    const st = el.style;
    const posicionar = () => {
      const r = ancora.getBoundingClientRect();
      const rolado = el.scrollTop;
      Object.assign(st, { position: 'fixed', margin: '0', right: 'auto', bottom: 'auto', left: '0px', top: '0px',
        width: `${r.width}px`, maxHeight: '' });
      // Um ancestral com `transform` (painel que desliza) vira a origem do `fixed`: desconta.
      const origem = el.getBoundingClientRect();
      const p = posicaoDaCaixa({ topo: r.top, base: r.bottom, altura: origem.height, janela: window.innerHeight });
      Object.assign(st, { left: `${r.left - origem.left}px`, top: `${p.top - origem.top}px`,
        maxHeight: p.cabe ? '' : `${p.altura}px` });
      el.scrollTop = rolado;
      // O campo saiu de vista ao rolar: a lista some junto, em vez de ficar solta na tela.
      const alvo = document.elementFromPoint(r.left + r.width / 2, Math.min(r.bottom - 3, window.innerHeight - 1));
      const visivel = r.bottom > 0 && r.top < window.innerHeight
        && (!alvo || ancora.contains(alvo) || el.contains(alvo) || alvo.contains(ancora));
      st.opacity = visivel ? '' : '0'; st.pointerEvents = visivel ? '' : 'none';
    };
    const aoRolar = (e) => { if (!(e.target instanceof Node && el.contains(e.target))) posicionar(); };
    posicionar();
    const ro = new ResizeObserver(posicionar);
    ro.observe(el); ro.observe(ancora);
    window.addEventListener('scroll', aoRolar, true);
    window.addEventListener('resize', posicionar);
    // Painel ainda deslizando quando a lista abriu: acerta no fim da animação.
    document.addEventListener('animationend', posicionar, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', aoRolar, true);
      window.removeEventListener('resize', posicionar);
      document.removeEventListener('animationend', posicionar, true);
    };
  }, [aberta]);
  return caixaRef;
}
