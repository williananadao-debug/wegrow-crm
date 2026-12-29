"use client";
import { useEffect, useMemo, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

// Fotos da instalação no cadastro do veículo: o instalador tira pelo celular (câmera ou galeria).
// As novas ficam na fila até o "Salvar" do cadastro (o veículo novo ainda não tem id).
export type FotoVeiculo = { path: string; nome: string; em: string };
export const BUCKET_FOTOS = 'contratos';

/** Reduz a foto (celular tira 4–8 MB) para no máx. 1600 px em JPEG — economiza armazenamento e envio. */
export async function reduzirFoto(f: File): Promise<Blob> {
  if (!f.type.startsWith('image/')) return f;
  try {
    const bmp = await createImageBitmap(f);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise<Blob>(res => c.toBlob(b => res(b || f), 'image/jpeg', 0.82));
  } catch { return f; }
}

/** Envia as fotos novas e devolve a lista final (existentes que ficaram + novas). */
export async function salvarFotosVeiculo(empresaId: string, veiculoId: string, ficam: FotoVeiculo[], novas: File[], removidas: FotoVeiculo[]) {
  const enviadas: FotoVeiculo[] = [];
  for (const f of novas) {
    const blob = await reduzirFoto(f);
    const path = `${empresaId}/rastreio-veiculos/${veiculoId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
    const { error } = await supabase.storage.from(BUCKET_FOTOS).upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw new Error(`Não deu para enviar a foto ${f.name}: ${error.message}`);
    enviadas.push({ path, nome: f.name, em: new Date().toISOString() });
  }
  const fotos = [...ficam, ...enviadas];
  const { error } = await supabase.from('rastreio_veiculos').update({ fotos }).eq('id', veiculoId);
  if (error) throw new Error(`Fotos enviadas, mas não deu para salvar no cadastro: ${error.message}`);
  if (removidas.length) await supabase.storage.from(BUCKET_FOTOS).remove(removidas.map(r => r.path)).catch(() => null);
  return fotos;
}

export default function FotosInstalacao({ ficam, novas, onFicam, onNovas, onRemover }: {
  ficam: FotoVeiculo[]; novas: File[];
  onFicam: (f: FotoVeiculo[]) => void; onNovas: (f: File[]) => void; onRemover: (f: FotoVeiculo) => void;
}) {
  const [urls, setUrls] = useState<Record<string, string>>({});

  // Miniaturas das fotos já salvas (bucket privado: link temporário)
  useEffect(() => {
    const faltam = ficam.filter(f => !urls[f.path]).map(f => f.path);
    if (!faltam.length) return;
    let vivo = true;
    supabase.storage.from(BUCKET_FOTOS).createSignedUrls(faltam, 3600).then(({ data }) => {
      if (!vivo) return;
      setUrls(u => ({ ...u, ...Object.fromEntries((data || []).filter(d => d.signedUrl && d.path).map(d => [d.path as string, d.signedUrl])) }));
    });
    return () => { vivo = false; };
  }, [ficam, urls]);

  const carregando = ficam.some(f => !urls[f.path]);
  // Prévia das fotos novas (link local do arquivo; liberado quando a lista muda)
  const previas = useMemo(() => novas.map(f => URL.createObjectURL(f)), [novas]);
  useEffect(() => () => previas.forEach(URL.revokeObjectURL), [previas]);

  const total = ficam.length + novas.length;
  return (
    <div className="col-span-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">Fotos da instalação ({total})</p>
        {carregando && <Loader2 size={13} className="animate-spin text-slate-500" />}
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {ficam.map(f => (
          <div key={f.path} className="relative aspect-square rounded-lg overflow-hidden bg-white/5">
            {urls[f.path] && (
              <a href={urls[f.path]} target="_blank" rel="noreferrer" title={f.nome}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urls[f.path]} alt={f.nome} className="w-full h-full object-cover" />
              </a>
            )}
            <button type="button" onClick={() => { onFicam(ficam.filter(x => x.path !== f.path)); onRemover(f); }} aria-label="Tirar foto"
              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"><X size={12} /></button>
          </div>
        ))}
        {novas.map((f, i) => (
          <div key={`${f.name}-${i}`} className="relative aspect-square rounded-lg overflow-hidden bg-white/5 ring-1 ring-sky-400/50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {previas[i] && <img src={previas[i]} alt={f.name} className="w-full h-full object-cover" />}
            <span className="absolute bottom-1 left-1 text-[9px] font-black uppercase bg-sky-400 text-[#0B1120] px-1 rounded">nova</span>
            <button type="button" onClick={() => onNovas(novas.filter((_, j) => j !== i))} aria-label="Tirar foto"
              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"><X size={12} /></button>
          </div>
        ))}
        <label className="aspect-square rounded-lg border border-dashed border-white/20 flex flex-col items-center justify-center gap-1 text-slate-400 text-[11px] font-bold cursor-pointer hover:bg-white/5">
          <Camera size={18} /> Adicionar
          <input type="file" accept="image/*" multiple className="hidden"
            onChange={e => { const fs = Array.from(e.target.files || []); if (fs.length) onNovas([...novas, ...fs].slice(0, 30)); e.target.value = ''; }} />
        </label>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Ex.: onde o rastreador ficou escondido, ligação dos fios, relé, chip e painel com o hodômetro. As fotos novas são enviadas ao clicar em Salvar.</p>
    </div>
  );
}
