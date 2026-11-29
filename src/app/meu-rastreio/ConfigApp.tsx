"use client";
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Gauge, Wrench, Plus, Check, Trash2, Clock, BellRing, KeyRound, X, Pencil } from 'lucide-react';
import type { Veiculo } from '../rastreio/shared';

type Manut = { id: string; nome: string; intervalo_km: number | null; intervalo_dias: number | null; ultima_km: number | null; ultima_em: string | null; ativo: boolean };
type Horario = { dias: number[]; inicio: string; fim: string };
type Config = { limite: number | null; odometro: number; horario: Horario | null; manutencoes: Manut[]; podeEditar: boolean };

const MODELOS = [
  { nome: 'Troca de óleo', km: 5000, dias: 180 },
  { nome: 'Filtro de ar', km: 10000, dias: 365 },
  { nome: 'Revisão', km: 10000, dias: 365 },
  { nome: 'Rodízio de pneus', km: 10000, dias: null },
  { nome: 'Correia dentada', km: 50000, dias: null },
  { nome: 'Licenciamento', km: null, dias: 365 },
  { nome: 'Seguro', km: null, dias: 365 },
];
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const km = (n: number) => `${Math.round(n).toLocaleString('pt-BR')} km`;
const hojeISO = () => new Date().toLocaleDateString('en-CA');

async function chamar(corpo: unknown) {
  const r = await fetch('/api/rastreio/app/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}

/** Quanto falta para a manutenção: a menor folga entre km e data. */
function situacaoManut(m: Manut, odo: number) {
  const restKm = m.intervalo_km && m.ultima_km != null ? m.intervalo_km - (odo - Number(m.ultima_km)) : null;
  const restDias = m.intervalo_dias && m.ultima_em ? m.intervalo_dias - Math.floor((Date.parse(hojeISO()) - Date.parse(m.ultima_em)) / 86400_000) : null;
  const pctKm = restKm != null && m.intervalo_km ? 1 - restKm / m.intervalo_km : 0;
  const pctDias = restDias != null && m.intervalo_dias ? 1 - restDias / m.intervalo_dias : 0;
  const pct = Math.max(0, Math.min(1, Math.max(pctKm, pctDias)));
  const vencida = (restKm != null && restKm <= 0) || (restDias != null && restDias <= 0);
  const partes = [
    restKm != null ? (restKm <= 0 ? `passou ${km(-restKm)}` : `faltam ${km(restKm)}`) : null,
    restDias != null ? (restDias <= 0 ? `venceu há ${-restDias} dia${restDias === -1 ? '' : 's'}` : `${restDias} dia${restDias === 1 ? '' : 's'}`) : null,
  ].filter(Boolean);
  return { pct, vencida, perto: !vencida && pct >= 0.85, texto: partes.join(' · ') };
}

// Aba "Ajustes" do app do cliente: alerta de velocidade, manutenção por km/data, horário de uso.
export default function ConfigApp({ veiculo, cor, onNotificacoes, onPin }: { veiculo: Veiculo; cor: string; onNotificacoes: () => void; onPin: () => void }) {
  const [c, setC] = useState<Config | null>(null);
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [limite, setLimite] = useState('');
  const [odo, setOdo] = useState<string | null>(null);
  const [form, setForm] = useState<{ nome: string; km: string; dias: string; ultimaKm: string } | null>(null);
  const [apagar, setApagar] = useState<string | null>(null);
  const [hor, setHor] = useState<Horario | null>(null);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/rastreio/app/config?veiculoId=${veiculo.id}`, { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || 'Não deu para carregar.'); return; }
    setC(j); setLimite(j.limite ? String(j.limite) : ''); setHor(j.horario);
  }, [veiculo.id]);
  useEffect(() => { void Promise.resolve().then(carregar); }, [carregar]);

  const fazer = async (chave: string, corpo: Record<string, unknown>, ok: string) => {
    setOcupado(chave); setMsg(null);
    try { await chamar({ veiculoId: veiculo.id, ...corpo }); setMsg({ ok: true, texto: ok }); await carregar(); return true; }
    catch (e) { setMsg({ ok: false, texto: (e as Error).message }); return false; }
    finally { setOcupado(null); }
  };

  if (erro) return <p className="text-center text-sm text-slate-400 py-10">{erro}</p>;
  if (!c) return <Loader2 size={20} className="animate-spin text-slate-500 mx-auto mt-10" />;
  const ed = c.podeEditar;
  const card = 'bg-[#0F172A] border border-white/10 rounded-2xl p-4';
  const titulo = 'text-[11px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2';
  const inp = 'min-h-11 bg-white/5 border border-white/15 rounded-xl px-3 text-base text-white outline-none focus:border-sky-400';
  const btn = 'min-h-11 px-4 rounded-xl font-black uppercase text-xs text-[#0B1120] disabled:opacity-40 inline-flex items-center justify-center gap-2';
  const chip = (ativo: boolean) => `min-h-10 px-3 rounded-xl text-sm font-bold border ${ativo ? 'text-[#0B1120] border-transparent' : 'bg-white/5 border-white/10 text-slate-200'}`;

  return (
    <div className="space-y-3 pb-4">
      {!ed && <p className="text-xs text-amber-300 px-1">Só o titular da conta pode alterar estes ajustes.</p>}
      {msg && <p role="status" className={`text-sm px-1 ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</p>}

      {/* Velocidade máxima */}
      <section className={card} aria-labelledby="cfg-vel">
        <p id="cfg-vel" className={titulo}><Gauge size={13} /> Alerta de velocidade máxima</p>
        <p className="text-sm text-slate-400 mt-1">{c.limite ? <>Avisa quando passar de <b className="text-white">{c.limite} km/h</b>.</> : 'Desligado.'}</p>
        {ed && (
          <>
            <div className="flex flex-wrap gap-2 mt-3">
              {[80, 100, 110, 120].map(n => (
                <button key={n} type="button" onClick={() => setLimite(String(n))} className={chip(limite === String(n))} style={limite === String(n) ? { background: cor } : undefined}>{n} km/h</button>
              ))}
            </div>
            <div className="flex gap-2 mt-2">
              <input id="cfg-limite" aria-label="Velocidade máxima em km/h" inputMode="numeric" value={limite} onChange={e => setLimite(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="km/h" className={`${inp} w-24`} />
              <button onClick={() => fazer('vel', { acao: 'velocidade', limite: limite || null }, limite ? `Alerta acima de ${limite} km/h ligado.` : 'Alerta de velocidade desligado.')}
                disabled={!!ocupado} className={`${btn} flex-1`} style={{ background: cor }}>{ocupado === 'vel' && <Loader2 size={14} className="animate-spin" />} Salvar</button>
              {c.limite != null && <button onClick={() => { setLimite(''); fazer('vel', { acao: 'velocidade', limite: null }, 'Alerta de velocidade desligado.'); }} disabled={!!ocupado}
                className="min-h-11 px-3 rounded-xl bg-white/5 border border-white/10 text-xs font-black uppercase text-slate-300">Desligar</button>}
            </div>
          </>
        )}
      </section>

      {/* Manutenção */}
      <section className={card} aria-labelledby="cfg-manut">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p id="cfg-manut" className={titulo}><Wrench size={13} /> Manutenção</p>
            <p className="text-sm text-slate-400 mt-1">Hodômetro: <b className="text-white tabular-nums">{km(c.odometro)}</b></p>
          </div>
          {ed && odo === null && <button onClick={() => setOdo(String(Math.round(c.odometro)))} className="min-h-10 px-3 rounded-xl bg-white/5 border border-white/10 text-xs font-bold text-slate-300 inline-flex items-center gap-1.5"><Pencil size={12} /> Corrigir km</button>}
        </div>
        {odo !== null && (
          <div className="mt-3 space-y-2">
            <label htmlFor="cfg-odo" className="text-xs text-slate-400">Quantos km o painel do carro mostra agora?</label>
            <div className="flex gap-2">
              <input id="cfg-odo" inputMode="numeric" value={odo} onChange={e => setOdo(e.target.value.replace(/[^\d]/g, '').slice(0, 7))} className={`${inp} flex-1`} />
              <button onClick={async () => { if (await fazer('odo', { acao: 'odometro', km: odo }, 'Hodômetro corrigido.')) setOdo(null); }} disabled={!!ocupado || !odo} className={btn} style={{ background: cor }}>Salvar</button>
              <button onClick={() => setOdo(null)} aria-label="Cancelar" className="min-h-11 w-11 rounded-xl bg-white/5 flex items-center justify-center"><X size={16} /></button>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-2">
          {c.manutencoes.length === 0 && <p className="text-sm text-slate-400">Nenhum lembrete ainda. Comece pela troca de óleo: o app avisa quando chegar a hora.</p>}
          {c.manutencoes.map(m => {
            const s = situacaoManut(m, c.odometro);
            const barra = s.vencida ? '#EF4444' : s.perto ? '#F59E0B' : cor;
            return (
              <article key={m.id} className={`rounded-xl border p-3 ${s.vencida ? 'border-red-500/40 bg-red-500/10' : 'border-white/10 bg-white/[0.03]'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-black">{m.nome}</p>
                    <p className="text-xs text-slate-400">A cada {[m.intervalo_km ? km(m.intervalo_km) : null, m.intervalo_dias ? `${m.intervalo_dias} dias` : null].filter(Boolean).join(' ou ')}</p>
                  </div>
                  <p className={`text-xs font-black text-right ${s.vencida ? 'text-red-300' : s.perto ? 'text-amber-300' : 'text-slate-300'}`}>{s.vencida ? 'VENCIDA' : s.texto}</p>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.round(s.pct * 100)}%`, background: barra }} /></div>
                {s.vencida && <p className="text-xs text-red-300 mt-1">{s.texto}</p>}
                <p className="text-[11px] text-slate-500 mt-1">Última: {m.ultima_km != null ? km(Number(m.ultima_km)) : '—'}{m.ultima_em ? ` em ${m.ultima_em.split('-').reverse().join('/')}` : ''}</p>
                {ed && (
                  <div className="flex gap-2 mt-2">
                    <button onClick={() => fazer(`f${m.id}`, { acao: 'manut-feito', id: m.id }, `${m.nome}: marcada como feita hoje (${km(c.odometro)}).`)} disabled={!!ocupado}
                      className="min-h-10 flex-1 rounded-xl bg-emerald-500/15 text-emerald-300 text-xs font-black uppercase inline-flex items-center justify-center gap-1.5">
                      {ocupado === `f${m.id}` ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Fiz hoje</button>
                    {apagar === m.id
                      ? <button onClick={async () => { await fazer(`x${m.id}`, { acao: 'manut-excluir', id: m.id }, `${m.nome} excluída.`); setApagar(null); }} className="min-h-10 px-3 rounded-xl bg-red-500 text-white text-xs font-black uppercase">Confirmar</button>
                      : <button onClick={() => setApagar(m.id)} aria-label={`Excluir ${m.nome}`} className="min-h-10 w-10 rounded-xl bg-white/5 flex items-center justify-center text-slate-400"><Trash2 size={14} /></button>}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {ed && !form && (
          <button onClick={() => setForm({ nome: 'Troca de óleo', km: '5000', dias: '180', ultimaKm: '' })} className="mt-3 w-full min-h-11 rounded-xl border border-dashed border-white/20 text-sm font-bold text-slate-200 inline-flex items-center justify-center gap-2">
            <Plus size={15} /> Novo lembrete
          </button>
        )}
        {ed && form && (
          <div className="mt-3 rounded-xl border border-white/10 p-3 space-y-3">
            <div className="flex flex-wrap gap-2">
              {MODELOS.map(m => (
                <button key={m.nome} type="button" onClick={() => setForm({ ...form, nome: m.nome, km: m.km ? String(m.km) : '', dias: m.dias ? String(m.dias) : '' })}
                  className={chip(form.nome === m.nome)} style={form.nome === m.nome ? { background: cor } : undefined}>{m.nome}</button>
              ))}
            </div>
            <div>
              <label htmlFor="cfg-mnome" className="text-xs text-slate-400">Nome</label>
              <input id="cfg-mnome" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value.slice(0, 60) })} className={`${inp} w-full mt-1`} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="cfg-mkm" className="text-xs text-slate-400">A cada (km)</label>
                <input id="cfg-mkm" inputMode="numeric" value={form.km} onChange={e => setForm({ ...form, km: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="ex.: 5000" className={`${inp} w-full mt-1`} />
              </div>
              <div>
                <label htmlFor="cfg-mdias" className="text-xs text-slate-400">Ou a cada (dias)</label>
                <input id="cfg-mdias" inputMode="numeric" value={form.dias} onChange={e => setForm({ ...form, dias: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="ex.: 180" className={`${inp} w-full mt-1`} />
              </div>
            </div>
            {form.km && (
              <div>
                <label htmlFor="cfg-mult" className="text-xs text-slate-400">Com quantos km foi a última vez? (em branco = agora, {km(c.odometro)})</label>
                <input id="cfg-mult" inputMode="numeric" value={form.ultimaKm} onChange={e => setForm({ ...form, ultimaKm: e.target.value.replace(/\D/g, '').slice(0, 7) })} className={`${inp} w-full mt-1`} />
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={async () => { if (await fazer('nova', { acao: 'manut-criar', nome: form.nome, km: form.km, dias: form.dias, ultimaKm: form.ultimaKm }, `Lembrete "${form.nome}" criado.`)) setForm(null); }}
                disabled={!!ocupado || !form.nome.trim() || (!form.km && !form.dias)} className={`${btn} flex-1`} style={{ background: cor }}>
                {ocupado === 'nova' && <Loader2 size={14} className="animate-spin" />} Salvar lembrete</button>
              <button onClick={() => setForm(null)} className="min-h-11 px-4 rounded-xl bg-white/5 text-xs font-black uppercase text-slate-300">Cancelar</button>
            </div>
          </div>
        )}
      </section>

      {/* Horário de uso */}
      <section className={card} aria-labelledby="cfg-hor">
        <p id="cfg-hor" className={titulo}><Clock size={13} /> Horário de uso permitido</p>
        <p className="text-sm text-slate-400 mt-1">{c.horario ? <>Avisa se o veículo for usado fora de <b className="text-white">{c.horario.inicio}–{c.horario.fim}</b> ({c.horario.dias.map(d => DIAS[d]).join(', ')}).</> : 'Desligado. Útil para saber se alguém usou o carro de madrugada ou no fim de semana.'}</p>
        {ed && !hor && <button onClick={() => setHor({ dias: [1, 2, 3, 4, 5], inicio: '07:00', fim: '19:00' })} className="mt-3 min-h-11 px-4 rounded-xl bg-white/5 border border-white/10 text-xs font-black uppercase text-slate-200">Ligar</button>}
        {ed && hor && (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias permitidos">
              {DIAS.map((d, i) => {
                const on = hor.dias.includes(i);
                return <button key={d} type="button" aria-pressed={on} onClick={() => setHor({ ...hor, dias: on ? hor.dias.filter(x => x !== i) : [...hor.dias, i] })}
                  className={`${chip(on)} w-12 px-0`} style={on ? { background: cor } : undefined}>{d}</button>;
              })}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="cfg-hini" className="text-xs text-slate-400">Das</label>
              <input id="cfg-hini" type="time" value={hor.inicio} onChange={e => setHor({ ...hor, inicio: e.target.value })} className={inp} />
              <label htmlFor="cfg-hfim" className="text-xs text-slate-400">às</label>
              <input id="cfg-hfim" type="time" value={hor.fim} onChange={e => setHor({ ...hor, fim: e.target.value })} className={inp} />
            </div>
            <div className="flex gap-2">
              <button onClick={() => fazer('hor', { acao: 'horario', horario: hor }, 'Horário de uso salvo.')} disabled={!!ocupado || !hor.dias.length} className={`${btn} flex-1`} style={{ background: cor }}>
                {ocupado === 'hor' && <Loader2 size={14} className="animate-spin" />} Salvar</button>
              <button onClick={async () => { if (c.horario) await fazer('hor', { acao: 'horario', horario: null }, 'Alerta de horário desligado.'); setHor(null); }}
                className="min-h-11 px-4 rounded-xl bg-white/5 text-xs font-black uppercase text-slate-300">Desligar</button>
            </div>
          </div>
        )}
      </section>

      {/* Atalhos */}
      <section className="grid grid-cols-2 gap-2">
        <button onClick={onNotificacoes} className="min-h-14 rounded-2xl bg-[#0F172A] border border-white/10 text-sm font-bold inline-flex items-center justify-center gap-2"><BellRing size={16} /> Notificações</button>
        {ed && <button onClick={onPin} className="min-h-14 rounded-2xl bg-[#0F172A] border border-white/10 text-sm font-bold inline-flex items-center justify-center gap-2"><KeyRound size={16} /> PIN de bloqueio</button>}
      </section>
    </div>
  );
}
