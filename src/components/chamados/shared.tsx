"use client";
import { useRef, useState } from 'react';
import { Paperclip, Send, Loader2, X, FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { comprimirImagem } from '@/lib/comprimirImagem';
import { STATUS_LABEL, TIPO_LABEL, type StatusChamado, type TipoChamado } from '@/lib/chamadosRegras';

export async function apiChamados(path: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}`, ...(init.headers || {}) },
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.erro || 'Falha na requisição.');
  return json;
}

export type AnexoEnvio = { nome: string; tipo: string; base64: string };

async function paraBase64(f: File): Promise<AnexoEnvio> {
  const arq = f.type.startsWith('image/') ? await comprimirImagem(f, 1600, 0.8) : f;
  const base64 = await new Promise<string>((res, rej) => {
    const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(arq);
  });
  return { nome: f.name, tipo: arq.type || f.type, base64 };
}

export const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const COR_STATUS: Record<StatusChamado, string> = {
  novo: 'border-sky-400/40 text-sky-300 bg-sky-400/10',
  em_atendimento: 'border-amber-400/40 text-amber-300 bg-amber-400/10',
  aguardando_cliente: 'border-purple-400/40 text-purple-300 bg-purple-400/10',
  encaminhado_n2: 'border-red-400/40 text-red-300 bg-red-400/10',
  resolvido: 'border-[#22C55E]/40 text-[#22C55E] bg-[#22C55E]/10',
  fechado: 'border-white/10 text-slate-400 bg-white/5',
};

export function SeloStatus({ status }: { status: string }) {
  const s = status as StatusChamado;
  return <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full border whitespace-nowrap ${COR_STATUS[s] || COR_STATUS.fechado}`}>{STATUS_LABEL[s] || status}</span>;
}

export function SeloTipo({ tipo }: { tipo: string }) {
  return <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">{TIPO_LABEL[tipo as TipoChamado] || tipo}</span>;
}

const COR_PRIORIDADE: Record<string, string> = {
  P1: 'bg-red-500 text-white', P2: 'bg-amber-400 text-[#0B1120]', P3: 'bg-white/10 text-slate-200', P4: 'bg-white/5 text-slate-400',
};
export function SeloPrioridade({ p }: { p: string }) {
  return <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${COR_PRIORIDADE[p] || COR_PRIORIDADE.P3}`}>{p}</span>;
}

type Msg = { id: number; autor_tipo: string; autor_nome: string | null; texto: string; interno?: boolean; created_at: string; anexos: { nome: string; tipo: string; url: string | null }[] };

// Conversa do chamado. `lado` = quem está olhando: as mensagens desse lado ficam à direita.
export function Conversa({ mensagens, lado }: { mensagens: Msg[]; lado: 'cliente' | 'suporte' }) {
  return (
    <div className="space-y-3">
      {mensagens.map(m => {
        if (m.autor_tipo === 'sistema') return (
          <div key={m.id} className={`text-center text-[11px] px-4 py-2 rounded-xl whitespace-pre-wrap ${m.interno ? 'text-slate-500 italic' : 'text-slate-300 bg-white/[0.03] border border-white/5'}`}>
            {m.texto} <span className="text-slate-600">· {dataHora(m.created_at)}</span>
          </div>
        );
        const meu = lado === 'cliente' ? m.autor_tipo === 'cliente' : m.autor_tipo !== 'cliente';
        return (
          <div key={m.id} className={`flex ${meu ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 border ${m.interno ? 'bg-amber-400/5 border-amber-400/30 border-dashed' : meu ? 'bg-[#22C55E]/10 border-[#22C55E]/20' : 'bg-[#1E293B]/80 border-white/10'}`}>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
                {m.interno && <span className="text-amber-300">Nota interna · </span>}{m.autor_nome || (m.autor_tipo === 'cliente' ? 'Cliente' : 'Suporte')} · {dataHora(m.created_at)}
              </p>
              <p className="text-sm text-slate-100 whitespace-pre-wrap break-words">{m.texto}</p>
              {m.anexos?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.anexos.map((a, i) => a.url && (a.tipo.startsWith('image/')
                    ? <a key={i} href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt={a.nome} className="h-24 rounded-lg border border-white/10 object-cover"/></a>
                    : <a key={i} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs text-sky-300 underline"><FileText size={12}/>{a.nome}</a>))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Caixa de resposta com anexo (até 3 imagens ou PDF).
export function Compositor({ onEnviar, placeholder, extra, desabilitado }: {
  onEnviar: (texto: string, anexos: AnexoEnvio[]) => Promise<void>; placeholder?: string; extra?: React.ReactNode; desabilitado?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const enviar = async () => {
    if (!texto.trim() || enviando) return;
    setEnviando(true); setErro('');
    try {
      await onEnviar(texto.trim(), await Promise.all(arquivos.map(paraBase64)));
      setTexto(''); setArquivos([]);
    } catch (e: any) { setErro(e.message || 'Não foi possível enviar.'); }
    finally { setEnviando(false); }
  };
  return (
    <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-3">
      <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={3} disabled={desabilitado}
        placeholder={placeholder || 'Escreva sua mensagem...'}
        className="w-full bg-transparent text-sm text-white placeholder:text-slate-600 outline-none resize-none"/>
      {arquivos.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {arquivos.map((f, i) => (
            <span key={i} className="text-[11px] bg-white/5 border border-white/10 rounded-lg px-2 py-1 flex items-center gap-1 text-slate-300">
              {f.name.slice(0, 28)}<button onClick={() => setArquivos(arquivos.filter((_, j) => j !== i))}><X size={11}/></button>
            </span>
          ))}
        </div>
      )}
      {erro && <p className="text-red-300 text-xs mb-2">{erro}</p>}
      <div className="flex items-center gap-2 flex-wrap">
        <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden
          onChange={e => setArquivos([...arquivos, ...Array.from(e.target.files || [])].slice(0, 3))}/>
        <button type="button" onClick={() => input.current?.click()} className="text-slate-400 hover:text-white flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest">
          <Paperclip size={13}/> Anexar print
        </button>
        {extra}
        <button type="button" onClick={enviar} disabled={!texto.trim() || enviando || desabilitado}
          className="ml-auto bg-[#22C55E] text-[#0B1120] px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 disabled:opacity-40">
          {enviando ? <Loader2 size={13} className="animate-spin"/> : <Send size={13}/>} Enviar
        </button>
      </div>
    </div>
  );
}
