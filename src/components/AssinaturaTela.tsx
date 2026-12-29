"use client";
import { useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, PenLine, X } from 'lucide-react';

// Assinatura com o dedo na tela (substitui o papel). Serve para qualquer documento do sistema:
// OS do Rastreio, chamados da Secretaria etc. Assinatura eletrônica simples (Lei 14.063/2020):
// junto com o desenho guardamos nome, data/hora, localização do aparelho e um código de
// conferência (SHA-256) do resumo do documento — quem salva é o componente que usa este.
export type AssinaturaColetada = {
  png: Blob; nome: string; documento: string | null; em: string;
  lat: number | null; lng: number | null; precisao_m: number | null; dispositivo: string;
};

function localizacao(): Promise<{ lat: number; lng: number; precisao_m: number } | null> {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude, precisao_m: Math.round(p.coords.accuracy) }),
      () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  });
}

export default function AssinaturaTela({ titulo, resumo, declaracao, onAssinar, onFechar }: {
  titulo: string;
  /** Linhas que a pessoa confere antes de assinar (o que foi feito, peças, fotos...). */
  resumo: string[];
  declaracao: string;
  onAssinar: (a: AssinaturaColetada) => Promise<void>;
  onFechar: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef(false);
  const [temTraco, setTemTraco] = useState(false);
  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [aceite, setAceite] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  // Canvas na resolução real da tela (senão o traço fica serrilhado no celular). Ao girar o
  // celular (deitar a tela) a área muda de tamanho: refaz a resolução e reaproveita o que já foi
  // assinado, esticado para o tamanho novo — senão o traço sai em outro lugar do toque.
  const estilo = (ctx: CanvasRenderingContext2D) => {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = 2.4 * dpr; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0B1120';
  };
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const ajustar = () => {
      const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (!w || !h || (w === c.width && h === c.height)) return;
      let copia: HTMLCanvasElement | null = null;
      if (c.width && c.height) { copia = document.createElement('canvas'); copia.width = c.width; copia.height = c.height; copia.getContext('2d')!.drawImage(c, 0, 0); }
      c.width = w; c.height = h;
      const ctx = c.getContext('2d')!;
      if (copia) ctx.drawImage(copia, 0, 0, w, h);
      estilo(ctx);
      desenhando.current = false;
    };
    ajustar();
    const ro = new ResizeObserver(ajustar); ro.observe(c);
    window.addEventListener('orientationchange', ajustar);
    return () => { ro.disconnect(); window.removeEventListener('orientationchange', ajustar); };
  }, []);

  // Posição do dedo em pixels do canvas (vale em pé ou deitado, com ou sem zoom)
  const ponto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (c.width / (r.width || 1)), y: (e.clientY - r.top) * (c.height / (r.height || 1)) };
  };
  const inicio = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    desenhando.current = true;
    const ctx = e.currentTarget.getContext('2d')!; estilo(ctx); const p = ponto(e);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.5, p.y + 0.5); ctx.stroke();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!desenhando.current) return;
    const ctx = e.currentTarget.getContext('2d')!; const p = ponto(e);
    ctx.lineTo(p.x, p.y); ctx.stroke(); setTemTraco(true);
  };
  const fim = () => { desenhando.current = false; };
  const limpar = () => {
    const c = canvas.current; if (!c) return;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setTemTraco(false);
  };

  const assinar = async () => {
    if (!canvas.current || !temTraco || nome.trim().length < 3 || !aceite) return;
    setSalvando(true); setErro('');
    try {
      // Fundo branco no PNG (o canvas é transparente)
      const c = canvas.current, out = document.createElement('canvas');
      out.width = c.width; out.height = c.height;
      const octx = out.getContext('2d')!; octx.fillStyle = '#fff'; octx.fillRect(0, 0, out.width, out.height); octx.drawImage(c, 0, 0);
      const png = await new Promise<Blob>((res, rej) => out.toBlob(b => (b ? res(b) : rej(new Error('Não deu para gerar a imagem.'))), 'image/png'));
      const loc = await localizacao();
      const ua = navigator.userAgent;
      const dispositivo = `${/iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : 'Outro'} · ${/CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'navegador'}`;
      await onAssinar({ png, nome: nome.trim(), documento: documento.replace(/\D/g, '') || null, em: new Date().toISOString(), lat: loc?.lat ?? null, lng: loc?.lng ?? null, precisao_m: loc?.precisao_m ?? null, dispositivo });
    } catch (e) { setErro((e as Error).message || 'Não deu para salvar a assinatura.'); }
    finally { setSalvando(false); }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="bg-[#0F172A] border border-white/10 w-full md:max-w-lg rounded-t-3xl md:rounded-3xl p-5 space-y-3 max-h-[95dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black flex items-center gap-2"><PenLine size={18} /> {titulo}</h2>
          <button onClick={onFechar} aria-label="Fechar" className="p-2 rounded-lg hover:bg-white/10"><X size={16} /></button>
        </div>
        <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 text-sm text-slate-300 space-y-1">
          {resumo.map((l, i) => <p key={i}>{l}</p>)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2 md:col-span-1">
            <label htmlFor="ass-nome" className="text-[11px] font-black uppercase tracking-widest text-slate-400">Nome de quem assina</label>
            <input id="ass-nome" value={nome} onChange={e => setNome(e.target.value.slice(0, 80))} autoComplete="name" className="w-full mt-1 min-h-11 bg-white/5 border border-white/15 rounded-xl px-3 text-base text-white outline-none focus:border-sky-400" />
          </div>
          <div className="col-span-2 md:col-span-1">
            <label htmlFor="ass-doc" className="text-[11px] font-black uppercase tracking-widest text-slate-400">CPF (opcional)</label>
            <input id="ass-doc" inputMode="numeric" value={documento} onChange={e => setDocumento(e.target.value.replace(/[^\d.\-]/g, '').slice(0, 14))} className="w-full mt-1 min-h-11 bg-white/5 border border-white/15 rounded-xl px-3 text-base text-white outline-none focus:border-sky-400" />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">Assine com o dedo</p>
            <button type="button" onClick={limpar} className="text-xs text-slate-400 inline-flex items-center gap-1 hover:text-white"><Eraser size={13} /> Limpar</button>
          </div>
          <canvas ref={canvas} onPointerDown={inicio} onPointerMove={move} onPointerUp={fim} onPointerCancel={fim} onPointerLeave={fim}
            className="w-full h-44 landscape:max-md:h-36 rounded-xl bg-white touch-none cursor-crosshair select-none" aria-label="Área para assinar" />
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
          <input type="checkbox" checked={aceite} onChange={e => setAceite(e.target.checked)} className="mt-1 w-4 h-4 accent-sky-400" />
          <span>{declaracao}</span>
        </label>
        <p className="text-[11px] text-slate-500">Ficam registrados nome, data e hora, localização deste aparelho e um código de conferência do documento (assinatura eletrônica, Lei 14.063/2020).</p>
        {erro && <p className="text-sm text-red-300">{erro}</p>}
        <button onClick={assinar} disabled={salvando || !temTraco || nome.trim().length < 3 || !aceite}
          className="w-full min-h-12 rounded-xl bg-emerald-500 text-[#0B1120] font-black uppercase text-sm disabled:opacity-40 inline-flex items-center justify-center gap-2">
          {salvando && <Loader2 size={16} className="animate-spin" />} Confirmar assinatura
        </button>
      </div>
    </div>
  );
}
