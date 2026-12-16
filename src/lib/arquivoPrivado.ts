import { useEffect, useState, type MouseEvent } from 'react';
import { supabase } from './supabase';

// Contratos e notas fiscais estão em bucket privado: a URL gravada não abre direto.
// Use no onClick de um <a href={url} target="_blank">: se o arquivo for privado, troca
// a navegação por um link temporário gerado no servidor (que confere a empresa).
const PRIVADO = /\/storage\/v1\/object\/(public|sign)\/(contratos|notas-fiscais|visitas|obras-arquivos)\//;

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

// Pra <img>: devolve um link temporário (10 min) do arquivo privado; arquivos públicos voltam
// como estão. Guarda em memória por 8 min pra não pedir de novo a cada renderização.
const cache = new Map<string, { url: string; ate: number }>();
async function assinar(url: string): Promise<string | null> {
  const c = cache.get(url);
  if (c && c.ate > Date.now()) return c.url;
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch('/api/arquivos/assinar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
    body: JSON.stringify({ url }),
  }).catch(() => null);
  const json = res ? await res.json().catch(() => ({})) : {};
  if (!res?.ok || !json.url) return null;
  cache.set(url, { url: json.url, ate: Date.now() + 8 * 60000 });
  return json.url;
}

export function useArquivoPrivado(url?: string | null): string | null {
  const [assinada, setAssinada] = useState<string | null>(() => (url && !ehArquivoPrivado(url) ? url : cache.get(url || '')?.url || null));
  useEffect(() => {
    let vivo = true;
    if (!url) { setAssinada(null); return; }
    if (!ehArquivoPrivado(url)) { setAssinada(url); return; }
    assinar(url).then(u => { if (vivo) setAssinada(u); });
    return () => { vivo = false; };
  }, [url]);
  return assinada;
}
