"use client";
import { Suspense, useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import { useAuth } from '@/lib/contexts/AuthContext';
import FilaChamados from '@/components/chamados/FilaChamados';
import { apiChamados } from '@/components/chamados/shared';

const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || '').split(',').map(e => e.trim());

// Fila de chamados da WeGrow (POP-03): todos os clientes, inclusive os da parceria (só leitura do N1 deles).
export default function ChamadosAdmin() {
  const { user, loading } = useAuth() || {};
  const isAdmin = !loading && !!user && ADMIN_EMAILS.includes(user.email || '');
  const [empresas, setEmpresas] = useState<{ id: string; nome: string }[]>([]);
  useEffect(() => {
    if (!isAdmin) return;
    apiChamados('/api/admin/empresas').then((l: any[]) => setEmpresas(l.map(e => ({ id: e.id, nome: e.nome })).sort((a, b) => a.nome.localeCompare(b.nome)))).catch(() => {});
  }, [isAdmin]);

  if (loading) return null;
  if (!isAdmin) return <p className="text-slate-400 p-10 text-center">Acesso restrito.</p>;
  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#22C55E] flex items-center gap-1.5"><LifeBuoy size={12}/> POP-03 · Atendimento</p>
        <h1 className="text-2xl md:text-3xl font-black uppercase italic tracking-tight text-white">Chamados</h1>
      </div>
      <Suspense fallback={null}><FilaChamados base="/admin/chamados" empresas={empresas}/></Suspense>
    </div>
  );
}
