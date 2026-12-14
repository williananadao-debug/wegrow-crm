"use client";
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { LifeBuoy, ArrowLeft } from 'lucide-react';
import FilaChamados from '@/components/chamados/FilaChamados';
import { apiChamados } from '@/components/chamados/shared';

// Chamados das rádios da carteira do parceiro: ele é o N1 (POP-03, item 3).
export default function ChamadosParceiro() {
  const [empresas, setEmpresas] = useState<{ id: string; nome: string }[] | null>(null);
  const [semAcesso, setSemAcesso] = useState(false);
  useEffect(() => {
    apiChamados('/api/parceiro')
      .then((r: any) => setEmpresas((r.empresas || []).map((e: any) => ({ id: e.id, nome: e.nome }))))
      .catch(() => setSemAcesso(true));
  }, []);

  if (semAcesso) return <p className="text-slate-400 p-10 text-center">Acesso restrito a parceiros WeGrow.</p>;
  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <Link href="/parceiro" className="text-slate-400 hover:text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5"><ArrowLeft size={13}/> Portal do parceiro</Link>
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#22C55E] flex items-center gap-1.5"><LifeBuoy size={12}/> Atendimento N1</p>
        <h1 className="text-2xl md:text-3xl font-black uppercase italic tracking-tight text-white">Chamados da carteira</h1>
        <p className="text-slate-400 text-sm mt-1">Erro no sistema ou algo que você não resolve? Use “Escalar ao N2” e a WeGrow assume.</p>
      </div>
      {empresas && <Suspense fallback={null}><FilaChamados base="/parceiro/chamados" empresas={empresas}/></Suspense>}
    </div>
  );
}
