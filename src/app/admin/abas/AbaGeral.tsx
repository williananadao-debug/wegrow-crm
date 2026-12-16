"use client";
import { useState, useEffect } from 'react';
import { Loader2, Save, Upload, Image as ImageIcon, Palette } from 'lucide-react';
import { AbaProps, headersAuth } from './types';
import { extrairCorDominante } from '@/lib/extrair-cor-logo';
import { SEGMENTOS, SEGMENTO_LABEL } from '@/lib/segmentos';

const PLANOS = ['essencial', 'pro', 'enterprise'];
const STATUS_OPTS = ['trial', 'ativa', 'suspensa'];
const STATUS_LABEL: Record<string, string> = { trial: 'Em teste (primeiro contato)', ativa: 'Cliente (fechado e operando)', suspensa: 'Suspensa' };

export default function AbaGeral({ empresa, token, onAtualizado }: AbaProps) {
  const [nome, setNome] = useState(empresa.nome);
  const [plano, setPlano] = useState(empresa.plano);
  const [status, setStatus] = useState(empresa.status);
  const [segmento, setSegmento] = useState(empresa.segmento || '');
  const [clienteDesde, setClienteDesde] = useState(empresa.cliente_desde || '');
  const [logoUrl, setLogoUrl] = useState<string | null>(empresa.logo_url || null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [extraindoCor, setExtraindoCor] = useState(false);
  const [corPrimaria, setCorPrimaria] = useState<string>(empresa.cor_primaria || '#22C55E');
  const [corSugerida, setCorSugerida] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNome(empresa.nome);
    setPlano(empresa.plano);
    setStatus(empresa.status);
    setSegmento(empresa.segmento || '');
    setClienteDesde(empresa.cliente_desde || '');
    setLogoUrl(empresa.logo_url || null);
    setCorPrimaria(empresa.cor_primaria || '#22C55E');
    setCorSugerida(false);
  }, [empresa.id]);

  const salvar = async () => {
    if (!nome.trim()) { alert('O nome da empresa não pode ficar vazio.'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/empresas', {
        method: 'PATCH',
        headers: headersAuth(token),
        body: JSON.stringify({ id: empresa.id, nome: nome.trim(), plano, status, modulos: empresa.modulos, cor_primaria: corPrimaria, segmento: segmento || null, cliente_desde: clienteDesde || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.erro || `Erro ao salvar (HTTP ${res.status}).`); return; }
      onAtualizado();
    } finally {
      setSaving(false);
    }
  };

  const uploadLogo = async (file: File) => {
    setUploadingLogo(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const ext = file.name.split('.').pop() || 'png';
      const res = await fetch('/api/admin/empresas/logo', {
        method: 'POST',
        headers: headersAuth(token),
        body: JSON.stringify({ empresaId: empresa.id, imagemBase64: base64, extensao: ext }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.erro || `Erro ao subir logo (HTTP ${res.status}).`); return; }
      setLogoUrl(json.logoUrl);
      onAtualizado();

      // Extrai a cor dominante da logo recém-enviada e sugere — não salva sozinho, só
      // preenche o campo pra quem está no God Mode confirmar (ou ajustar) antes de "Salvar".
      setExtraindoCor(true);
      const cor = await extrairCorDominante(base64);
      if (cor) { setCorPrimaria(cor); setCorSugerida(true); }
      setExtraindoCor(false);
    } catch (err: any) {
      alert('Erro ao subir logo: ' + (err?.message || 'erro desconhecido.'));
    } finally {
      setUploadingLogo(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <label className="text-xs font-semibold text-slate-500 mb-1 block">Nome da Empresa</label>
        <input value={nome} onChange={e => setNome(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none focus:border-[#22C55E]"/>
      </div>

      <div>
        <label className="text-xs font-semibold text-slate-500 mb-1 block">Logo (aparece no menu lateral do cliente)</label>
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center overflow-hidden flex-shrink-0">
            {logoUrl ? <img src={logoUrl} alt="Logo" className="w-full h-full object-contain"/> : <ImageIcon size={18} className="text-slate-600"/>}
          </div>
          <label className="flex-1 flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer transition-all">
            {uploadingLogo ? <Loader2 size={14} className="animate-spin"/> : <Upload size={14}/>}
            {uploadingLogo ? 'Enviando...' : 'Subir logo'}
            <input type="file" accept="image/*" className="hidden" disabled={uploadingLogo} onChange={e => { const f = e.target.files?.[0]; if (f) uploadLogo(f); }}/>
          </label>
        </div>
        <p className="text-[9px] text-slate-600 mt-1.5">Sem logo, o menu mostra um quadrado com a inicial do nome.</p>
      </div>

      <div>
        <label className="text-xs font-semibold text-slate-500 mb-1 block flex items-center gap-1.5">
          <Palette size={11} /> Cor de marca (aplicada no menu do cliente)
        </label>
        <div className="flex items-center gap-3">
          <input type="color" value={corPrimaria} onChange={e => { setCorPrimaria(e.target.value); setCorSugerida(false); }}
            className="w-12 h-10 rounded-lg bg-white/5 border border-white/10 cursor-pointer" />
          <input value={corPrimaria} onChange={e => { setCorPrimaria(e.target.value); setCorSugerida(false); }}
            className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-mono outline-none focus:border-[#22C55E]" />
        </div>
        <p className="text-[9px] text-slate-600 mt-1.5">
          {extraindoCor ? 'Extraindo cor dominante da logo...' : corSugerida ? 'Sugerida automaticamente a partir da logo — ajuste se quiser antes de salvar.' : 'Some das cores em todo o menu lateral do cliente.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-semibold text-slate-500 mb-1 block">Plano</label>
          <select value={plano} onChange={e => setPlano(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none">
            {PLANOS.map(p => <option key={p} value={p} className="bg-[#0B1120] capitalize">{p}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-500 mb-1 block">Estágio</label>
          <select value={status} onChange={e => setStatus(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none">
            {STATUS_OPTS.map(s => <option key={s} value={s} className="bg-[#0B1120]">{STATUS_LABEL[s] || s}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-semibold text-slate-500 mb-1 block">Segmento</label>
          <select value={segmento} onChange={e => setSegmento(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none">
            <option value="" className="bg-[#0B1120]">— sem segmento —</option>
            {SEGMENTOS.map(s => <option key={s} value={s} className="bg-[#0B1120]">{SEGMENTO_LABEL[s]}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-500 mb-1 block">Cliente desde</label>
          <input type="date" value={clienteDesde} onChange={e => setClienteDesde(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none [color-scheme:dark]"/>
          <p className="text-[9px] text-slate-600 mt-1">Preenche sozinho quando vira cliente. Conta nas metas de clientes novos desse mês.</p>
        </div>
      </div>

      <button onClick={salvar} disabled={saving} className="bg-[#22C55E] text-[#0B1120] px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
        {saving ? <Loader2 size={12} className="animate-spin"/> : <Save size={12}/>} Salvar
      </button>

      <div className="pt-4 border-t border-white/5">
        <p className="text-[10px] text-slate-600 font-mono">ID: {empresa.id}</p>
      </div>
    </div>
  );
}
