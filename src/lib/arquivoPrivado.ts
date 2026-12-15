import type { MouseEvent } from 'react';
import { supabase } from './supabase';

// Contratos e notas fiscais estão em bucket privado: a URL gravada não abre direto.
// Use no onClick de um <a href={url} target="_blank">: se o arquivo for privado, troca
// a navegação por um link temporário gerado no servidor (que confere a empresa).
const PRIVADO = /\/storage\/v1\/object\/(public|sign)\/(contratos|notas-fiscais)\//;

export function ehArquivoPrivado(url?: string | null) {
  return !!url && PRIVADO.test(url);
}

export async function abrirArquivo(url: string, e?: MouseEvent) {
  if (!ehArquivoPrivado(url)) {
    if (!e) window.open(url, '_blank', 'noopener');
    return;
  }
  e?.preventDefault();
  const janela = window.open('', '_blank'); // abre já no clique, senão o navegador bloqueia o popup
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/arquivos/assinar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
      body: JSON.stringify({ url }),
    });
    const json = await res.json();
    if (!res.ok || !json.url) throw new Error(json.error || 'Não foi possível abrir o arquivo.');
    if (janela) janela.location.href = json.url; else window.location.href = json.url;
  } catch (err: any) {
    janela?.close();
    alert(err.message || 'Não foi possível abrir o arquivo.');
  }
}
