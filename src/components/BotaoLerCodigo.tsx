"use client";
import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { iniciarLeitorCamera } from '@/lib/leitorCamera';

// Botão de câmera ao lado de um campo: lê o código de barras/QR da etiqueta e devolve só os números.
//   tipo "imei"  → pega a sequência de 15 dígitos (etiqueta do rastreador traz "IMEI:86..." ou só o número)
//   tipo "iccid" → 19 ou 20 dígitos (cartão do chip)
type Tipo = 'imei' | 'iccid';

function extrair(texto: string, tipo: Tipo) {
  const blocos = texto.match(/\d+/g) || [];
  if (tipo === 'imei') return blocos.find(b => b.length === 15) || blocos.find(b => b.length >= 14 && b.length <= 17) || null;
  return blocos.find(b => b.length >= 18 && b.length <= 22) || null;
}

export default function BotaoLerCodigo({ tipo, onLer, titulo }: { tipo: Tipo; onLer: (valor: string) => void; titulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState('');
  const [lidoOutro, setLidoOutro] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  // onLer chega como função nova a cada render do pai: guardado em ref para não reabrir a câmera
  const onLerRef = useRef(onLer);
  useEffect(() => { onLerRef.current = onLer; }, [onLer]);

  useEffect(() => {
    if (!aberto || !video.current) return;
    let parar: (() => void) | null = null;
    let fim = false;
    iniciarLeitorCamera(video.current, 'barras', texto => {
      if (fim) return;
      const valor = extrair(texto, tipo);
      if (!valor) { setLidoOutro(texto.slice(0, 40)); return; }
      fim = true;
      navigator.vibrate?.(80);
      onLerRef.current(valor);
      setAberto(false);
    }).then(p => { if (fim) p(); else parar = p; })
      .catch(() => setErro('Não deu para abrir a câmera. Libere a câmera para este site no navegador e tente de novo.'));
    return () => { fim = true; parar?.(); };
  }, [aberto, tipo]);

  const nome = tipo === 'imei' ? 'IMEI' : 'ICCID';
  return (
    <>
      <button type="button" onClick={() => { setErro(''); setLidoOutro(''); setAberto(true); }} title={titulo || `Ler o ${nome} pela câmera`}
        aria-label={titulo || `Ler o ${nome} pela câmera`}
        className="shrink-0 w-11 h-11 rounded-xl bg-sky-400/15 text-sky-300 hover:bg-sky-400/25 flex items-center justify-center">
        <Camera size={18} />
      </button>
      {aberto && (
        <div className="fixed inset-0 z-[70] bg-black/90 flex flex-col items-center justify-center p-4 gap-3" onClick={() => setAberto(false)}>
          <div className="w-full max-w-md relative" onClick={e => e.stopPropagation()}>
            <video ref={video} playsInline muted className="w-full rounded-2xl bg-black aspect-[4/3] object-cover" />
            <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-20 border-2 border-sky-400/80 rounded-xl pointer-events-none" />
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" className="absolute top-2 right-2 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center"><X size={18} /></button>
          </div>
          <p className="text-sm text-slate-200 text-center max-w-md">Aponte para o <b>código de barras do {nome}</b> na etiqueta {tipo === 'imei' ? 'do rastreador' : 'do chip'}. Lê sozinho.</p>
          {lidoOutro && <p className="text-xs text-amber-300 text-center">Li &quot;{lidoOutro}&quot;, mas não é um {nome}. Aponte para o outro código da etiqueta.</p>}
          {erro && <p className="text-sm text-red-300 text-center max-w-md">{erro}</p>}
        </div>
      )}
    </>
  );
}
