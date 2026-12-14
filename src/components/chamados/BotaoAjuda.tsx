"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LifeBuoy } from 'lucide-react';
import { apiChamados } from './shared';

// Botão "Ajuda" da barra do topo: abre a central de chamados (POP-03) e marca resposta nova.
export default function BotaoAjuda() {
  const pathname = usePathname();
  const [novas, setNovas] = useState(0);
  useEffect(() => {
    apiChamados('/api/chamados').then(r => setNovas((r.chamados || []).filter((c: any) => c.nao_lido_cliente).length)).catch(() => {});
  }, [pathname]);
  return (
    <Link href="/ajuda" title="Ajuda e chamados"
      className="relative flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl px-3 py-2 text-slate-400 hover:text-white transition-all">
      <LifeBuoy size={14}/>
      <span className="hidden md:inline text-[10px] font-bold uppercase tracking-widest">Ajuda</span>
      {novas > 0 && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#22C55E] text-[#0B1120] text-[9px] font-black flex items-center justify-center">{novas}</span>}
    </Link>
  );
}
