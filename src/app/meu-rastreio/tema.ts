"use client";
import { useEffect, useState } from 'react';
import { CHAVE_TEMA as CHAVE } from './temaScript';

// Tema do app do cliente: escuro (padrão), claro ou automático (segue o celular).
// A classe "tema-claro" no <html> troca as cores (src/app/meu-rastreio/tema.css).
export type Tema = 'escuro' | 'claro' | 'auto';

export function temaSalvo(): Tema {
  try { const t = localStorage.getItem(CHAVE); if (t === 'claro' || t === 'auto' || t === 'escuro') return t; } catch { /* sem storage */ }
  return 'escuro';
}

export function aplicarTema(t: Tema) {
  const claro = t === 'claro' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.classList.toggle('tema-claro', claro);
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', claro ? '#F1F5F9' : '#0B1120');
}

export function useTema() {
  const [tema, setTemaState] = useState<Tema>('escuro');
  useEffect(() => {
    const t = temaSalvo();
    void Promise.resolve().then(() => setTemaState(t));
    aplicarTema(t);
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const mudou = () => { if (temaSalvo() === 'auto') aplicarTema('auto'); };
    mq.addEventListener('change', mudou);
    return () => mq.removeEventListener('change', mudou);
  }, []);
  const setTema = (t: Tema) => {
    setTemaState(t);
    try { localStorage.setItem(CHAVE, t); } catch { /* sem storage */ }
    aplicarTema(t);
  };
  return { tema, setTema };
}
