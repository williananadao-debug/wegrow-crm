// Script que roda antes da tela aparecer (sem piscar escuro → claro). Sem "use client":
// o layout (componente de servidor) precisa do texto em si.
export const CHAVE_TEMA = 'rastreio_tema';
export const SCRIPT_TEMA = `try{var t=localStorage.getItem('${CHAVE_TEMA}');if(t==='claro'||(t==='auto'&&matchMedia('(prefers-color-scheme: light)').matches))document.documentElement.classList.add('tema-claro')}catch(e){}`;
