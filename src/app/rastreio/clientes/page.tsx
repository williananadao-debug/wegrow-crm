"use client";
import { useEffect, useMemo, useState, useCallback } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Search, Users, Car, Pencil, X, Lock, Phone, Smartphone, Trash2, Copy, Check, MessageCircle, Mail, ShieldOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import BotaoLerCodigo from '@/components/BotaoLerCodigo';
import FotosInstalacao, { salvarFotosVeiculo, type FotoVeiculo } from './FotosInstalacao';
import { normalizarPlanos, fmtReal, faixaAdesao, type Plano } from '@/lib/rastreioPlanos';
import {
  useRastreioAccess, COLUNAS_VEICULO, situacao, SITUACAO_INFO, fmtMoeda, mascaraPlaca, mascaraDocumento, apiRastreio,
  type ClienteRastreio, type Veiculo,
} from '../shared';

const CLIENTE_VAZIO = { tipo: 'PF' as 'PF' | 'PJ', nome: '', documento: '', telefone: '', email: '', endereco: '', cidade: '', mensalidade: '', dia_vencimento: '10', status: 'ativo', observacoes: '', relatorio_email: '', plano: '', valor_adesao: '' };
const VEICULO_VAZIO = {
  placa: '', descricao: '', tipo: 'carro', imei: '', modelo_rastreador: '', chip_numero: '', chip_operadora: '', alimentacao_pela_chave: false,
  tem_bloqueio: true, ignicao_virtual: false, instalado_em: new Date().toLocaleDateString('en-CA'), instalado_por: '', limite_velocidade: '', grupo: '', odometro: '', consumo: '', horarioAtivo: false, horarioDias: [1, 2, 3, 4, 5] as number[], horarioIni: '07:00', horarioFim: '19:00',
};
const TIPOS = [['carro', 'Carro'], ['moto', 'Moto'], ['caminhao', 'Caminhão'], ['van', 'Van/Utilitário'], ['maquina', 'Máquina'], ['outro', 'Outro']];

type Modal =
  | { tipo: 'instalacao'; clienteId: string | null }   // novo veículo (cliente novo ou existente)
  | { tipo: 'veiculo'; veiculo: Veiculo }               // editar veículo
  | { tipo: 'cliente'; cliente: ClienteRastreio };      // editar cliente

export default function RastreioClientesPage() {
  const { authLoading, perfil, temRastreio, podeBloquear } = useRastreioAccess();
  const empresaId = perfil?.empresa_id as string | undefined;

  const [clientes, setClientes] = useState<ClienteRastreio[]>([]);
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [cf, setCf] = useState(CLIENTE_VAZIO);
  const [vf, setVf] = useState(VEICULO_VAZIO);
  // Fotos da instalação: as que já estão salvas, as novas (vão no Salvar) e as tiradas da lista
  const [fotosFicam, setFotosFicam] = useState<FotoVeiculo[]>([]);
  const [fotosNovas, setFotosNovas] = useState<File[]>([]);
  const [fotosRemovidas, setFotosRemovidas] = useState<FotoVeiculo[]>([]);
  // Estoque: rastreadores e chips livres para puxar no cadastro do veículo
  type ItemEstoque = { id: number; tipo: string; modelo: string | null; imei: string | null; chip_numero: string | null; chip_operadora: string | null; iccid: string | null };
  const [estoque, setEstoque] = useState<ItemEstoque[]>([]);
  const [chipEstoqueId, setChipEstoqueId] = useState<number | null>(null);
  const carregarEstoque = useCallback(async () => {
    const { data } = await supabase.from('rastreio_equipamentos').select('id, tipo, modelo, imei, chip_numero, chip_operadora, iccid')
      .eq('status', 'estoque').order('created_at').limit(1000);
    setEstoque((data as ItemEstoque[]) || []);
  }, []);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  // Tabela de preços da empresa (Financeiro → Regras → Planos e preços)
  const [planos, setPlanos] = useState<Plano[]>([]);
  useEffect(() => {
    if (!empresaId) return;
    supabase.from('rastreio_cobranca_config').select('planos').eq('empresa_id', empresaId).maybeSingle()
      .then(({ data }) => setPlanos(normalizarPlanos((data as { planos?: unknown } | null)?.planos)));
  }, [empresaId]);

  const carregar = useCallback(async () => {
    if (!empresaId) return;
    const [{ data: cs }, { data: vs }] = await Promise.all([
      supabase.from('rastreio_clientes').select('*').eq('empresa_id', empresaId).order('nome'),
      supabase.from('rastreio_veiculos').select(COLUNAS_VEICULO).eq('empresa_id', empresaId).order('placa'),
    ]);
    setClientes((cs as ClienteRastreio[]) || []);
    setVeiculos((vs as Veiculo[]) || []);
    setLoading(false);
    return (vs as Veiculo[]) || [];
  }, [empresaId]);

  // ?nova=1 abre a nova instalação; ?veiculo=<id> abre a edição (link do detalhe do veículo).
  useEffect(() => {
    carregar()?.then(vs => {
      const q = new URLSearchParams(window.location.search);
      if (q.get('nova')) abrirInstalacao(null);
      const vid = q.get('veiculo');
      const alvo = vid && vs?.find(v => v.id === vid);
      if (alvo) abrirVeiculo(alvo);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregar]);

  const porCliente = useMemo(() => {
    const m: Record<string, Veiculo[]> = {};
    veiculos.forEach(v => { (m[v.cliente_id || '_'] ||= []).push(v); });
    return m;
  }, [veiculos]);

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter(c => [c.nome, c.documento, c.telefone, ...(porCliente[c.id] || []).flatMap(v => [v.placa, v.imei])]
      .some(x => String(x || '').toLowerCase().includes(q)));
  }, [clientes, busca, porCliente]);

  const gruposExistentes = useMemo(() => [...new Set(veiculos.map(v => v.grupo).filter(Boolean) as string[])].sort(), [veiculos]);

  const receitaMensal = clientes.filter(c => c.status === 'ativo').reduce((s, c) => s + Number(c.mensalidade || 0), 0);
  const ativos = veiculos.filter(v => v.status === 'ativo').length;

  function abrirInstalacao(clienteId: string | null) {
    setCf(CLIENTE_VAZIO); setVf(VEICULO_VAZIO); setErro(''); setChipEstoqueId(null);
    setFotosFicam([]); setFotosNovas([]); setFotosRemovidas([]);
    void carregarEstoque();
    setModal({ tipo: 'instalacao', clienteId });
  }
  function abrirVeiculo(v: Veiculo) {
    setVf({
      placa: v.placa, descricao: v.descricao || '', tipo: v.tipo, imei: v.imei, modelo_rastreador: v.modelo_rastreador || '', alimentacao_pela_chave: Boolean(v.alimentacao_pela_chave),
      chip_numero: v.chip_numero || '', chip_operadora: v.chip_operadora || '', tem_bloqueio: v.tem_bloqueio, ignicao_virtual: Boolean(v.ignicao_virtual),
      instalado_em: v.instalado_em || '', instalado_por: v.instalado_por || '', limite_velocidade: v.limite_velocidade ? String(v.limite_velocidade) : '', consumo: v.consumo_km_l ? String(v.consumo_km_l) : '', horarioAtivo: Boolean(v.horario_uso), horarioDias: v.horario_uso?.dias || [1, 2, 3, 4, 5], horarioIni: v.horario_uso?.inicio || '07:00', horarioFim: v.horario_uso?.fim || '19:00',
      grupo: v.grupo || '', odometro: v.odometro_km ? String(Math.round(Number(v.odometro_km))) : '',
    });
    setErro(''); setChipEstoqueId(null);
    setFotosFicam(Array.isArray(v.fotos) ? v.fotos : []); setFotosNovas([]); setFotosRemovidas([]);
    void carregarEstoque();
    setModal({ tipo: 'veiculo', veiculo: v });
  }
  function abrirCliente(c: ClienteRastreio) {
    setCf({
      tipo: c.tipo, nome: c.nome, documento: c.documento ? mascaraDocumento(c.documento) : '', telefone: c.telefone || '', email: c.email || '',
      endereco: c.endereco || '', cidade: c.cidade || '', mensalidade: String(c.mensalidade ?? ''), dia_vencimento: String(c.dia_vencimento ?? '10'),
      status: c.status, observacoes: c.observacoes || '', relatorio_email: c.relatorio_email || '',
      plano: c.plano || '', valor_adesao: c.valor_adesao != null ? String(c.valor_adesao).replace('.', ',') : '',
    });
    setErro('');
    setModal({ tipo: 'cliente', cliente: c });
  }

  const dadosCliente = () => ({
    tipo: cf.tipo, nome: cf.nome.trim(), documento: cf.documento.replace(/\D/g, '') || null, telefone: cf.telefone.trim() || null,
    email: cf.email.trim() || null, endereco: cf.endereco.trim() || null, cidade: cf.cidade.trim() || null,
    mensalidade: Number(String(cf.mensalidade).replace(',', '.')) || 0, dia_vencimento: Number(cf.dia_vencimento) || null,
    status: cf.status, observacoes: cf.observacoes.trim() || null, relatorio_email: cf.relatorio_email || null,
    plano: cf.plano || null, valor_adesao: cf.valor_adesao.trim() ? Number(cf.valor_adesao.replace(/\./g, '').replace(',', '.')) || 0 : null,
  });
  // Hodômetro informado = novo ponto de partida (o cron soma os km do rastreador a partir de hoje).
  const dadosOdometro = (anterior?: number | null) => {
    const km = Number(vf.odometro.replace(/\D/g, ''));
    if (!vf.odometro.trim() || !(km >= 0) || Math.round(Number(anterior || 0)) === km) return {};
    return { odometro_base_km: km, odometro_base_em: new Date().toLocaleDateString('en-CA'), odometro_km: km };
  };
  const dadosVeiculo = () => ({
    placa: mascaraPlaca(vf.placa), descricao: vf.descricao.trim() || null, tipo: vf.tipo, imei: vf.imei.replace(/\s/g, ''), alimentacao_pela_chave: vf.alimentacao_pela_chave,
    modelo_rastreador: vf.modelo_rastreador.trim() || null, chip_numero: vf.chip_numero.trim() || null, chip_operadora: vf.chip_operadora.trim() || null,
    tem_bloqueio: vf.tem_bloqueio, ignicao_virtual: vf.ignicao_virtual, instalado_em: vf.instalado_em || null, instalado_por: vf.instalado_por.trim() || null,
    limite_velocidade: Number(vf.limite_velocidade) || null, grupo: vf.grupo.trim().slice(0, 40) || null,
    consumo_km_l: Number(String(vf.consumo).replace(',', '.')) || null,
    horario_uso: vf.horarioAtivo ? { dias: vf.horarioDias, inicio: vf.horarioIni, fim: vf.horarioFim } : null,
  });

  const validarVeiculo = () => {
    const d = dadosVeiculo();
    if (d.placa.length < 7) return 'Placa incompleta (7 caracteres).';
    // 6 a 20 dígitos: IMEI de rastreador tem 15, mas o ID de alguns modelos (H02) e do app
    // Traccar Client (teste com celular) é menor.
    if (!/^\d{6,20}$/.test(d.imei)) return 'IMEI deve ter só números (o do rastreador costuma ter 15). Está na etiqueta do rastreador.';
    return '';
  };

  // Plano do cliente do veículo aberto: com plano, o relé de bloqueio segue o plano e fica travado.
  const idPlanoVeiculo = !modal ? '' : modal.tipo === 'veiculo' ? clientes.find(c => c.id === modal.veiculo.cliente_id)?.plano || ''
    : modal.tipo === 'instalacao' ? (modal.clienteId ? clientes.find(c => c.id === modal.clienteId)?.plano || '' : cf.plano) : '';
  const planoVeiculo = planos.find(p => p.id === idPlanoVeiculo) || null;
  const bloqueioDoPlano = () => (planoVeiculo ? { tem_bloqueio: planoVeiculo.bloqueio } : {});
  const salvar = async () => {
    if (!modal || !empresaId) return;
    setErro('');
    setSalvando(true);
    try {
      if (modal.tipo === 'cliente') {
        if (!cf.nome.trim()) throw new Error('Informe o nome do cliente.');
        const { error } = await supabase.from('rastreio_clientes').update(dadosCliente()).eq('id', modal.cliente.id);
        if (error) throw error;
        const pl = planos.find(p => p.id === cf.plano);
        if (pl) await supabase.from('rastreio_veiculos').update({ tem_bloqueio: pl.bloqueio }).eq('cliente_id', modal.cliente.id).eq('empresa_id', empresaId as string);
        setAviso('Cliente atualizado.');
      } else {
        const msg = validarVeiculo();
        if (msg) throw new Error(msg);
        let veiculoId: string;
        if (modal.tipo === 'veiculo') {
          const { error } = await supabase.from('rastreio_veiculos').update({ ...dadosVeiculo(), ...bloqueioDoPlano(), ...dadosOdometro(modal.veiculo.odometro_km) }).eq('id', modal.veiculo.id);
          if (error) throw error;
          veiculoId = modal.veiculo.id;
        } else {
          let clienteId = modal.clienteId;
          if (!clienteId) {
            if (!cf.nome.trim()) throw new Error('Informe o nome do cliente.');
            const { data, error } = await supabase.from('rastreio_clientes').insert({ empresa_id: empresaId, ...dadosCliente() }).select('id').single();
            if (error) throw error;
            clienteId = data.id;
          }
          const { data, error } = await supabase.from('rastreio_veiculos').insert({ empresa_id: empresaId, cliente_id: clienteId, ...dadosVeiculo(), ...bloqueioDoPlano(), ...dadosOdometro() }).select('id').single();
          if (error) throw error;
          veiculoId = data.id;
        }
        // Fotos da instalação (só manda se algo mudou). Falha aqui não desfaz o cadastro do veículo.
        let avisoFotos = '';
        if (fotosNovas.length || fotosRemovidas.length) {
          try { await salvarFotosVeiculo(empresaId, veiculoId, fotosFicam, fotosNovas, fotosRemovidas); }
          catch (e) { avisoFotos = ` Atenção: ${(e as Error).message}`; }
        }
        await baixarDoEstoque(veiculoId).catch(() => null);
        // Cadastra/atualiza o IMEI no servidor de rastreio (não bloqueia o salvamento se falhar).
        const r = await apiRastreio('dispositivo', { veiculoId }).catch(e => ({ mensagem: (e as Error).message }));
        setAviso((r?.mensagem ? `Veículo salvo. ${r.mensagem}` : 'Veículo salvo e vinculado ao servidor de rastreio.') + avisoFotos);
      }
      setModal(null);
      carregar();
    } catch (err: unknown) {
      const m = (err as { message?: string })?.message || 'Erro ao salvar.';
      setErro(m.includes('rastreio_veiculos_imei_ativo_uq') ? 'Esse IMEI já está em outro veículo ativo.' : m);
    } finally {
      setSalvando(false);
    }
  };

  // Estoque ↔ veículo: o rastreador (pelo IMEI) e o chip escolhido passam a "instalado" neste
  // veículo; numa troca, o aparelho antigo deste veículo volta para "em estoque".
  const baixarDoEstoque = async (veiculoId: string) => {
    const imei = vf.imei.replace(/\D/g, '');
    if (imei) {
      await supabase.from('rastreio_equipamentos').update({ status: 'estoque', veiculo_id: null })
        .eq('veiculo_id', veiculoId).eq('tipo', 'rastreador').eq('status', 'instalado').neq('imei', imei);
      await supabase.from('rastreio_equipamentos').update({ status: 'instalado', veiculo_id: veiculoId }).eq('imei', imei).in('status', ['estoque', 'instalado']);
    }
    if (chipEstoqueId) await supabase.from('rastreio_equipamentos').update({ status: 'instalado', veiculo_id: veiculoId }).eq('id', chipEstoqueId);
  };

  // Link de uso único do app do cliente (/meu-rastreio). Fica na tela com "Copiar" e "WhatsApp":
  // copiar/abrir janela depois de esperar o servidor é bloqueado em silêncio pelo Safari, então
  // a ação final é sempre um toque do usuário.
  const [gerandoAcesso, setGerandoAcesso] = useState<string | null>(null);
  const [linkAcesso, setLinkAcesso] = useState<{ nome: string; link: string; texto: string; fone: string; dias: number } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const enviarAcesso = async (c: ClienteRastreio) => {
    setGerandoAcesso(c.id);
    try {
      const r = await apiRastreio('convite', { clienteId: c.id });
      const texto = `Olá, ${c.nome.split(' ')[0]}! Aqui está o seu acesso ao app de rastreamento do seu veículo. Toque no link para entrar (vale por ${r.validadeDias} dias e só uma vez):
${r.link}

Abra no Chrome ou no Safari (não dentro do WhatsApp). No iPhone, se for usar pelo ícone da tela inicial, abra o ícone e cole este link no campo "Ou cole o link aqui".`;
      const fone = String(c.telefone || '').replace(/\D/g, '');
      setCopiado(false);
      setLinkAcesso({ nome: c.nome, link: r.link, texto, fone: fone ? (fone.length <= 11 ? `55${fone}` : fone) : '', dias: r.validadeDias });
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setGerandoAcesso(null);
    }
  };
  const [enviandoRelatorio, setEnviandoRelatorio] = useState(false);
  const enviarRelatorioTeste = async (clienteId: string) => {
    setEnviandoRelatorio(true);
    try {
      const r = await apiRastreio('relatorio-email', { clienteId, frequencia: cf.relatorio_email || 'semanal' });
      alert(`Relatório enviado para ${r.email}.`);
    } catch (err) { alert((err as Error).message); } finally { setEnviandoRelatorio(false); }
  };

  // Acessos ao app: celulares logados (revogar) + convite para outra pessoa (PJ: motorista/gestor).
  type Sessao = { id: number; nome: string | null; veiculo_ids: string[] | null; pode_bloquear: boolean; dispositivo: string | null; ultimo_acesso: string | null; created_at: string; push: string | null };
  const [acessos, setAcessos] = useState<{ cliente: ClienteRastreio; sessoes: Sessao[]; pendentes: number; teste?: { ok: boolean; msg: string } | null } | null>(null);
  const [extra, setExtra] = useState({ nome: '', telefone: '', veiculoIds: [] as string[], podeBloquear: false });
  const [carregandoAcessos, setCarregandoAcessos] = useState(false);
  const abrirAcessos = async (c: ClienteRastreio, revogar?: number, testePush?: { sessaoId: number; sonoro: boolean }) => {
    setCarregandoAcessos(true);
    try {
      const r = await apiRastreio('acessos', { clienteId: c.id, revogar, testePush });
      setAcessos({ cliente: c, sessoes: r.sessoes, pendentes: r.convitesPendentes.length, teste: r.teste });
    } catch (err) { alert((err as Error).message); } finally { setCarregandoAcessos(false); }
  };
  const convidarExtra = async () => {
    if (!acessos || !extra.nome.trim()) return;
    setCarregandoAcessos(true);
    try {
      const c = acessos.cliente;
      const r = await apiRastreio('convite', { clienteId: c.id, extra });
      const fone = extra.telefone.replace(/\D/g, '');
      const texto = `Olá, ${extra.nome.split(' ')[0]}! Aqui está o seu acesso ao app de rastreamento (${c.nome}). Toque no link para entrar (vale por ${r.validadeDias} dias e só uma vez):
${r.link}

Abra no Chrome ou no Safari (não dentro do WhatsApp).`;
      setAcessos(null);
      setExtra({ nome: '', telefone: '', veiculoIds: [], podeBloquear: false });
      setCopiado(false);
      setLinkAcesso({ nome: extra.nome, link: r.link, texto, fone: fone ? (fone.length <= 11 ? `55${fone}` : fone) : '', dias: r.validadeDias });
    } catch (err) { alert((err as Error).message); } finally { setCarregandoAcessos(false); }
  };

  // Login e senha permanentes (CPF/CNPJ ou celular + senha gerada). A senha só aparece agora.
  const [escolhaAcesso, setEscolhaAcesso] = useState<ClienteRastreio | null>(null);
  const [senhaGerada, setSenhaGerada] = useState<{ login: string; senha: string; link: string; texto: string; fone: string; email: string | null } | null>(null);
  const [acessoMsg, setAcessoMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [acessoOcupado, setAcessoOcupado] = useState(false);
  const abrirEscolhaAcesso = (c: ClienteRastreio) => { setEscolhaAcesso(c); setSenhaGerada(null); setAcessoMsg(null); setCopiado(false); };
  const gerarSenhaApp = async () => {
    if (!escolhaAcesso) return;
    setAcessoOcupado(true); setAcessoMsg(null);
    try {
      const r = await apiRastreio('senha-app', { clienteId: escolhaAcesso.id, acao: 'gerar' });
      const texto = `Olá, ${escolhaAcesso.nome.split(' ')[0]}! Este é o seu acesso ao app de rastreamento do seu veículo:

Endereço: ${r.link}
Login: ${r.login}
Senha: ${r.senha}

Depois de entrar, adicione o app à tela inicial do celular. Guarde esta senha.`;
      const fone = String(escolhaAcesso.telefone || '').replace(/\D/g, '');
      setSenhaGerada({ login: r.login, senha: r.senha, link: r.link, texto, fone: fone ? (fone.length <= 11 ? `55${fone}` : fone) : '', email: r.email });
    } catch (err) { setAcessoMsg({ ok: false, texto: (err as Error).message }); } finally { setAcessoOcupado(false); }
  };
  const enviarSenhaEmail = async () => {
    if (!escolhaAcesso || !senhaGerada) return;
    setAcessoOcupado(true); setAcessoMsg(null);
    try {
      const r = await apiRastreio('senha-app', { clienteId: escolhaAcesso.id, acao: 'email', senha: senhaGerada.senha });
      setAcessoMsg({ ok: true, texto: `E-mail enviado para ${r.email}.` });
    } catch (err) { setAcessoMsg({ ok: false, texto: (err as Error).message }); } finally { setAcessoOcupado(false); }
  };
  const copiarSenha = async () => {
    if (!senhaGerada) return;
    const ok = await navigator.clipboard?.writeText(senhaGerada.texto).then(() => true).catch(() => false);
    if (ok) setCopiado(true);
  };

  const copiarLink = async () => {
    if (!linkAcesso) return;
    const ok = await navigator.clipboard?.writeText(linkAcesso.link).then(() => true).catch(() => false);
    if (ok) setCopiado(true);
    else {
      // Sem permissão de área de transferência: seleciona o texto para o usuário copiar na mão.
      const el = document.getElementById('link-acesso') as HTMLInputElement | null;
      el?.focus(); el?.select();
    }
  };

  const desativarVeiculo = async (v: Veiculo) => {
    if (!confirm(`Desativar ${v.placa}? O rastreador para de aparecer no mapa (o histórico fica guardado).`)) return;
    await supabase.from('rastreio_veiculos').update({ status: 'inativo' }).eq('id', v.id);
    setModal(null);
    carregar();
  };

  const excluirVeiculo = async (v: Veiculo) => {
    const digitado = prompt(`Excluir ${v.placa} DE VEZ? Apaga também todo o histórico (trajetos, alertas, bloqueios). Isso não tem volta.\n\nPara confirmar, digite a placa:`);
    if (digitado == null) return;
    if (digitado.trim().toUpperCase() !== v.placa) { alert('Placa não confere. Nada foi excluído.'); return; }
    try {
      const r = await apiRastreio('veiculo-excluir', { veiculoId: v.id });
      setAviso(r.mensagem);
      setModal(null);
      carregar();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const excluirCliente = async (c: ClienteRastreio) => {
    if (!confirm(`Excluir ${c.nome} de vez? Some da lista, perde o acesso ao app e, se tiver cobrança automática, ela é cancelada. Veículos inativos dele continuam guardados, sem dono.`)) return;
    try {
      const r = await apiRastreio('cliente-excluir', { clienteId: c.id });
      setAviso(r.mensagem);
      setModal(null);
      carregar();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  if (authLoading) return <div className="p-8 flex justify-center"><Loader2 size={24} className="animate-spin text-slate-600" /></div>;
  if (!temRastreio) return <div className="p-8 text-slate-400 text-sm">O módulo Rastreio não está ativo pra sua empresa.</div>;

  const inp = 'w-full bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-sky-400';
  const lbl = 'text-[10px] font-black uppercase text-slate-500 ml-1';
  const mostrarCliente = modal && (modal.tipo === 'cliente' || (modal.tipo === 'instalacao' && !modal.clienteId));
  const mostrarVeiculo = modal && modal.tipo !== 'cliente';
  const clienteDoModal = modal?.tipo === 'instalacao' && modal.clienteId ? clientes.find(c => c.id === modal.clienteId) : null;

  return (
    <div className="md:p-8 pb-20 text-white">
      <Link href="/rastreio" className="inline-flex items-center gap-1 text-xs font-black uppercase text-slate-500 hover:text-white mb-3"><ArrowLeft size={14} /> Frota</Link>
      <header className="mb-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <h1 className="text-2xl md:text-4xl font-black tracking-tighter uppercase italic text-sky-400 flex items-center gap-2 md:gap-3">
          <Users className="w-6 h-6 md:w-8 md:h-8 shrink-0" /> Clientes do rastreio
        </h1>
        <button onClick={() => abrirInstalacao(null)} className="inline-flex items-center gap-2 bg-sky-400 text-[#0B1120] hover:scale-105 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all w-fit">
          <Plus size={14} /> Nova instalação
        </button>
      </header>

      {aviso && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 px-4 py-3 text-sm font-bold flex justify-between">{aviso}<button onClick={() => setAviso('')}><X size={14} /></button></div>}

      <div className="grid grid-cols-3 gap-3 mb-4">
        <Card label="Clientes" valor={String(clientes.length)} />
        <Card label="Veículos ativos" valor={String(ativos)} />
        <Card label="Mensalidades (ativos)" valor={fmtMoeda(receitaMensal)} cor="text-[#22C55E]" />
      </div>

      <div className="relative mb-4">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Nome, CPF/CNPJ, telefone, placa ou IMEI" className={`${inp} pl-9`} />
      </div>

      {loading ? <div className="p-8 flex justify-center"><Loader2 size={24} className="animate-spin text-slate-600" /></div> : (
        <div className="space-y-3">
          {lista.map(c => (
            <div key={c.id} className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-black">{c.nome} <span className="text-[10px] font-black text-slate-500 ml-1">{c.tipo}</span>
                    {c.status !== 'ativo' && <span className="ml-2 text-[10px] font-black uppercase text-amber-400">{c.status}</span>}</p>
                  <p className="text-xs text-slate-400">
                    {[c.documento ? mascaraDocumento(c.documento) : null, c.cidade].filter(Boolean).join(' · ')}
                    {c.telefone && <a href={`https://wa.me/55${c.telefone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="ml-2 text-sky-400 inline-flex items-center gap-1"><Phone size={11} />{c.telefone}</a>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-black text-[#22C55E]">{fmtMoeda(c.mensalidade)}/mês</span>
                  <button onClick={() => abrirEscolhaAcesso(c)} disabled={gerandoAcesso === c.id || c.status === 'cancelado'} className="px-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-[10px] font-black uppercase inline-flex items-center gap-1 disabled:opacity-40" title="Login e senha do cliente no app (WhatsApp ou e-mail)">
                    {gerandoAcesso === c.id ? <Loader2 size={12} className="animate-spin" /> : <Smartphone size={12} />} Acesso ao app
                  </button>
                  <button onClick={() => abrirAcessos(c)} className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] font-black uppercase text-slate-200 inline-flex items-center gap-1" title="Celulares logados, notificações (testar) e acessos extras (motorista, gestor)"><Smartphone size={12} /> Celulares</button>
                  <button onClick={() => abrirCliente(c)} className="p-2 rounded-lg bg-white/5 hover:bg-white/10" title="Editar cliente"><Pencil size={13} /></button>
                  <button onClick={() => abrirInstalacao(c.id)} className="px-3 py-2 rounded-lg bg-sky-400/10 text-sky-300 hover:bg-sky-400/20 text-[10px] font-black uppercase inline-flex items-center gap-1"><Plus size={12} /> Veículo</button>
                </div>
              </div>
              {(porCliente[c.id] || []).length > 0 && (
                <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                  {(porCliente[c.id] || []).map(v => {
                    const s = situacao(v);
                    return (
                      <div key={v.id} className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${v.status === 'inativo' ? 'border-white/5 opacity-50' : 'border-white/10 bg-white/[0.02]'}`}>
                        <Link href={`/rastreio/veiculos/${v.id}`} className="min-w-0 flex items-center gap-2 hover:text-sky-300">
                          <Car size={14} className="shrink-0 text-slate-500" />
                          <span className="font-black tracking-wider">{v.placa}</span>
                          <span className="text-xs text-slate-400 truncate">{v.descricao}</span>
                          {v.grupo && <span className="text-[10px] font-black uppercase text-violet-300 bg-violet-500/10 px-1.5 py-0.5 rounded">{v.grupo}</span>}
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          {v.status === 'inativo' ? <span className="text-[10px] font-black uppercase text-slate-500">inativo</span>
                            : <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${v.bloqueado ? 'text-red-400 bg-red-500/10 border-red-500/30' : SITUACAO_INFO[s].classe}`}>{v.bloqueado ? <Lock size={10} className="inline" /> : SITUACAO_INFO[s].label}</span>}
                          <button onClick={() => abrirVeiculo(v)} className="p-1.5 rounded-lg hover:bg-white/10" title="Editar veículo"><Pencil size={12} /></button>
                          {v.status === 'inativo' && podeBloquear && (
                            <button onClick={() => excluirVeiculo(v)} className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-400/80" title="Excluir de vez"><Trash2 size={12} /></button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {lista.length === 0 && <p className="text-center text-sm text-slate-500 py-10">{clientes.length ? 'Nada encontrado.' : 'Nenhum cliente ainda — comece por "Nova instalação".'}</p>}
        </div>
      )}

      {acessos && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center px-4 py-6 overflow-y-auto overscroll-contain" onClick={() => setAcessos(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-lg my-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-black uppercase flex items-center gap-2"><Smartphone size={18} /> Acessos · {acessos.cliente.nome}</h2>
              <button onClick={() => setAcessos(null)} className="p-2 rounded-lg hover:bg-white/10"><X size={16} /></button>
            </div>
            <p className="text-[11px] font-black uppercase tracking-widest text-slate-400 mb-2">Celulares logados ({acessos.sessoes.length})</p>
            {acessos.teste && <p role="status" className={`text-xs mb-2 rounded-lg px-3 py-2 ${acessos.teste.ok ? 'bg-emerald-500/10 text-emerald-300' : 'bg-red-500/10 text-red-300'}`}>{acessos.teste.msg}</p>}
            {acessos.sessoes.length === 0 ? <p className="text-xs text-slate-500 mb-4">Nenhum celular entrou ainda.{acessos.pendentes ? ` ${acessos.pendentes} link(s) gerado(s) ainda sem uso.` : ''}</p> : (
              <ul className="divide-y divide-white/5 text-xs mb-4">
                {acessos.sessoes.map(se => {
                  const placas = se.veiculo_ids?.map(id => veiculos.find(v => v.id === id)?.placa).filter(Boolean).join(', ');
                  return (
                    <li key={se.id} className="py-2 flex items-center gap-2">
                      <span className="flex-1 min-w-0">
                        <b className="text-slate-200">{se.nome || 'Titular'}</b>
                        <span className="text-slate-500"> · {se.dispositivo || 'celular'} · entrou {new Date(se.created_at).toLocaleDateString('pt-BR')}</span>
                        <span className={`block font-bold ${se.push ? 'text-emerald-400' : 'text-amber-400'}`}>{se.push ? `🔔 Recebe notificações (${se.push})` : '🔕 Não recebe notificações (não entrou pelo app da loja ou não permitiu)'}</span>
                        {se.push && (
                          <span className="flex gap-1 mt-1">
                            <button disabled={carregandoAcessos} onClick={() => abrirAcessos(acessos.cliente, undefined, { sessaoId: se.id, sonoro: false })} className="px-2 py-1 rounded-lg border border-white/15 text-[10px] font-black uppercase text-slate-200 hover:bg-white/10 disabled:opacity-40">Testar notificação</button>
                            <button disabled={carregandoAcessos} onClick={() => abrirAcessos(acessos.cliente, undefined, { sessaoId: se.id, sonoro: true })} className="px-2 py-1 rounded-lg border border-red-500/40 text-[10px] font-black uppercase text-red-300 hover:bg-red-500/10 disabled:opacity-40">Testar sonoro</button>
                          </span>
                        )}
                        <span className="block text-slate-500">{placas ? `Só ${placas}` : 'Todos os veículos'}{se.pode_bloquear ? ' · pode bloquear' : ' · sem bloqueio'}{se.ultimo_acesso ? ` · último uso ${new Date(se.ultimo_acesso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
                      </span>
                      <button onClick={() => { if (confirm('Desconectar este celular? Ele vai precisar de um link novo para entrar.')) abrirAcessos(acessos.cliente, se.id); }}
                        className="text-[10px] font-black uppercase text-red-400/80 hover:text-red-300 inline-flex items-center gap-1"><ShieldOff size={12} /> Revogar</button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
              <p className="text-[11px] font-black uppercase tracking-widest text-sky-400">Acesso para outra pessoa</p>
              <p className="text-[11px] text-slate-500">Ex.: motorista ou gestor da empresa cliente. Vê só os veículos marcados; o PIN de bloqueio é o do titular.</p>
              <div className="grid grid-cols-2 gap-2">
                <input value={extra.nome} onChange={e => setExtra({ ...extra, nome: e.target.value })} placeholder="Nome" className="bg-white/[0.03] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-sky-400" />
                <input value={extra.telefone} onChange={e => setExtra({ ...extra, telefone: e.target.value })} placeholder="WhatsApp (opcional)" inputMode="tel" className="bg-white/[0.03] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-sky-400" />
              </div>
              <div className="flex flex-wrap gap-1">
                {(porCliente[acessos.cliente.id] || []).filter(v => v.status === 'ativo').map(v => {
                  const on = extra.veiculoIds.includes(v.id);
                  return (
                    <button key={v.id} onClick={() => setExtra({ ...extra, veiculoIds: on ? extra.veiculoIds.filter(x => x !== v.id) : [...extra.veiculoIds, v.id] })}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-black border ${on ? 'bg-sky-400 text-[#0B1120] border-sky-400' : 'border-white/10 text-slate-300'}`}>{v.placa}</button>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-500">{extra.veiculoIds.length ? `${extra.veiculoIds.length} veículo(s) marcado(s)` : 'Nenhum marcado = vê todos os veículos'}</p>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={extra.podeBloquear} onChange={e => setExtra({ ...extra, podeBloquear: e.target.checked })} className="accent-sky-400" /> Pode bloquear/desbloquear
              </label>
              <button onClick={convidarExtra} disabled={!extra.nome.trim() || carregandoAcessos}
                className="w-full rounded-xl py-2.5 font-black text-xs uppercase bg-sky-400 text-[#0B1120] disabled:opacity-40 inline-flex items-center justify-center gap-2">
                {carregandoAcessos && <Loader2 size={13} className="animate-spin" />} Gerar link de acesso
              </button>
            </div>
          </div>
        </div>
      )}

      {escolhaAcesso && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => !acessoOcupado && setEscolhaAcesso(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-black uppercase flex items-center gap-2"><Smartphone size={18} /> Acesso ao app</h2>
              <button onClick={() => setEscolhaAcesso(null)} className="p-2 rounded-lg hover:bg-white/10"><X size={16} /></button>
            </div>
            <p className="text-sm text-slate-400 mb-4"><b className="text-white">{escolhaAcesso.nome}</b> entra no app com login e senha, em quantos celulares quiser.</p>
            {!senhaGerada ? (
              <>
                <button onClick={gerarSenhaApp} disabled={acessoOcupado} className="w-full rounded-xl py-3 font-black text-xs uppercase bg-emerald-500 text-[#0B1120] inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  {acessoOcupado ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />} Gerar login e senha
                </button>
                <p className="text-[11px] text-slate-500 mt-2">Se o cliente já tinha senha, ela deixa de valer. Os celulares que já estão logados continuam.</p>
              </>
            ) : (
              <>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 text-sm space-y-1 font-mono">
                  <p><span className="text-slate-500 font-sans text-xs">Login </span>{senhaGerada.login}</p>
                  <p><span className="text-slate-500 font-sans text-xs">Senha </span><b className="text-lg text-white">{senhaGerada.senha}</b></p>
                  <p className="text-xs text-slate-400 break-all">{senhaGerada.link}</p>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <a href={`https://wa.me/${senhaGerada.fone}?text=${encodeURIComponent(senhaGerada.texto)}`} target="_blank" rel="noreferrer"
                    className="rounded-xl py-3 font-black text-[11px] uppercase bg-emerald-500 text-[#0B1120] inline-flex items-center justify-center gap-1.5"><MessageCircle size={14} /> WhatsApp</a>
                  <button onClick={enviarSenhaEmail} disabled={acessoOcupado || !senhaGerada.email} title={senhaGerada.email ? `Enviar para ${senhaGerada.email}` : 'Cliente sem e-mail cadastrado'}
                    className="rounded-xl py-3 font-black text-[11px] uppercase bg-sky-400 text-[#0B1120] inline-flex items-center justify-center gap-1.5 disabled:opacity-40">
                    {acessoOcupado ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />} E-mail</button>
                  <button onClick={copiarSenha} className="rounded-xl py-3 font-black text-[11px] uppercase bg-white/5 border border-white/10 inline-flex items-center justify-center gap-1.5">
                    {copiado ? <><Check size={14} className="text-emerald-400" /> Copiado</> : <><Copy size={14} /> Copiar</>}</button>
                </div>
                {!senhaGerada.email && <p className="text-[11px] text-slate-500 mt-2">Sem e-mail no cadastro: mande pelo WhatsApp ou cadastre o e-mail no cliente.</p>}
                <p className="text-[11px] text-slate-500 mt-2">A senha aparece só agora. Se perder, gere outra.</p>
              </>
            )}
            {acessoMsg && <p className={`text-sm mt-3 ${acessoMsg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{acessoMsg.texto}</p>}
            <button onClick={() => { const c = escolhaAcesso; setEscolhaAcesso(null); enviarAcesso(c); }} className="w-full mt-4 text-xs text-slate-400 hover:text-white underline">
              Prefere um link de uso único? Gerar link
            </button>
          </div>
        </div>
      )}

      {linkAcesso && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setLinkAcesso(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-black uppercase flex items-center gap-2"><Smartphone size={18} /> Acesso ao app</h2>
              <button onClick={() => setLinkAcesso(null)} className="p-2 rounded-lg hover:bg-white/10"><X size={16} /></button>
            </div>
            <p className="text-sm text-slate-400 mb-3">Link novo para <b className="text-white">{linkAcesso.nome}</b>. Funciona <b className="text-white">uma vez, em um celular</b>, por {linkAcesso.dias} dias. Links gerados antes continuam valendo até serem usados.</p>
            <input id="link-acesso" readOnly value={linkAcesso.link} onFocus={e => e.currentTarget.select()}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2.5 text-xs text-slate-200 font-mono outline-none focus:border-sky-400 mb-3" />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={copiarLink} className="rounded-xl py-3 font-black text-xs uppercase bg-white/5 border border-white/10 hover:bg-white/10 inline-flex items-center justify-center gap-2">
                {copiado ? <><Check size={14} className="text-emerald-400" /> Copiado</> : <><Copy size={14} /> Copiar link</>}
              </button>
              <a href={`https://wa.me/${linkAcesso.fone}?text=${encodeURIComponent(linkAcesso.texto)}`} target="_blank" rel="noreferrer"
                className="rounded-xl py-3 font-black text-xs uppercase bg-emerald-500 text-[#0B1120] inline-flex items-center justify-center gap-2">
                <MessageCircle size={14} /> WhatsApp
              </a>
            </div>
            {!linkAcesso.fone && <p className="text-[11px] text-slate-500 mt-3">Cliente sem telefone cadastrado: o WhatsApp abre para você escolher o contato.</p>}
          </div>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center px-4 py-6 overflow-y-auto overscroll-contain" onClick={() => !salvando && setModal(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-5 md:p-6 w-full max-w-2xl my-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-black uppercase">
                {modal.tipo === 'cliente' ? 'Editar cliente' : modal.tipo === 'veiculo' ? `Editar ${modal.veiculo.placa}` : clienteDoModal ? `Novo veículo · ${clienteDoModal.nome}` : 'Nova instalação'}
              </h2>
              <button onClick={() => setModal(null)} className="p-2 rounded-lg hover:bg-white/10"><X size={16} /></button>
            </div>

            {mostrarCliente && (
              <section className="mb-5">
                <p className="text-[11px] font-black uppercase tracking-widest text-sky-400 mb-2">Cliente</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="col-span-2 md:col-span-1">
                    <label className={lbl}>Tipo</label>
                    <select value={cf.tipo} onChange={e => setCf({ ...cf, tipo: e.target.value as 'PF' | 'PJ' })} className={inp}>
                      <option value="PF" className="bg-[#0B1120]">Pessoa física</option><option value="PJ" className="bg-[#0B1120]">Empresa</option>
                    </select>
                  </div>
                  <div className="col-span-2 md:col-span-3"><label className={lbl}>{cf.tipo === 'PF' ? 'Nome completo' : 'Razão social / nome'}</label><input value={cf.nome} onChange={e => setCf({ ...cf, nome: e.target.value })} className={inp} /></div>
                  <div className="col-span-2"><label className={lbl}>{cf.tipo === 'PF' ? 'CPF' : 'CNPJ'}</label><input value={cf.documento} onChange={e => setCf({ ...cf, documento: mascaraDocumento(e.target.value) })} className={inp} inputMode="numeric" /></div>
                  <div className="col-span-2"><label className={lbl}>Telefone / WhatsApp</label><input value={cf.telefone} onChange={e => setCf({ ...cf, telefone: e.target.value })} className={inp} inputMode="tel" /></div>
                  <div className="col-span-2"><label className={lbl}>E-mail</label><input value={cf.email} onChange={e => setCf({ ...cf, email: e.target.value })} className={inp} type="email" /></div>
                  <div className="col-span-2"><label className={lbl}>Cidade</label><input value={cf.cidade} onChange={e => setCf({ ...cf, cidade: e.target.value })} className={inp} /></div>
                  <div className="col-span-2 md:col-span-4"><label className={lbl}>Endereço</label><input value={cf.endereco} onChange={e => setCf({ ...cf, endereco: e.target.value })} className={inp} /></div>
                  {planos.length > 0 && (
                    <div className="col-span-2">
                      <label className={lbl}>Plano</label>
                      <select value={cf.plano} onChange={e => { const p = planos.find(x => x.id === e.target.value); setCf({ ...cf, plano: e.target.value, ...(p ? { mensalidade: String(p.mensalidade).replace('.', ',') } : {}) }); }} className={inp}>
                        <option value="" className="bg-[#0B1120]">Sem plano (valor livre)</option>
                        {planos.map(p => <option key={p.id} value={p.id} className="bg-[#0B1120]">{p.nome} · {fmtReal(p.mensalidade)}/mês</option>)}
                      </select>
                    </div>
                  )}
                  {(() => {
                    const p = planos.find(x => x.id === cf.plano);
                    const v = Number(cf.valor_adesao.replace(/\./g, '').replace(',', '.'));
                    const fora = p && p.adesao_max > 0 && cf.valor_adesao.trim() && (v < p.adesao_min || v > p.adesao_max);
                    return (
                      <div className="col-span-2">
                        <label className={lbl}>Adesão negociada (R$)</label>
                        <input value={cf.valor_adesao} onChange={e => setCf({ ...cf, valor_adesao: e.target.value })} className={inp} inputMode="decimal" placeholder={p && p.adesao_max > 0 ? String(p.adesao_min).replace('.', ',') : '0,00'} />
                        {p && p.adesao_max > 0 && <p className={`text-[10px] mt-1 ${fora ? 'text-amber-300 font-bold' : 'text-slate-500'}`}>{fora ? 'Fora da faixa do plano: ' : 'Faixa do plano: '}{faixaAdesao(p)}</p>}
                      </div>
                    );
                  })()}
                  <div><label className={lbl}>Mensalidade (R$)</label><input value={cf.mensalidade} onChange={e => setCf({ ...cf, mensalidade: e.target.value })} className={inp} inputMode="decimal" placeholder="69,90" /></div>
                  <div><label className={lbl}>Vencimento (dia)</label><input value={cf.dia_vencimento} onChange={e => setCf({ ...cf, dia_vencimento: e.target.value.replace(/\D/g, '').slice(0, 2) })} className={inp} inputMode="numeric" /></div>
                  {modal.tipo === 'cliente' && (
                    <div className="col-span-2">
                      <label className={lbl}>Situação</label>
                      <select value={cf.status} onChange={e => setCf({ ...cf, status: e.target.value })} className={inp}>
                        <option value="ativo" className="bg-[#0B1120]">Ativo</option><option value="suspenso" className="bg-[#0B1120]">Suspenso (inadimplente)</option><option value="cancelado" className="bg-[#0B1120]">Cancelado</option>
                      </select>
                    </div>
                  )}
                  <div className="col-span-2">
                    <label className={lbl}>Relatório por e-mail</label>
                    <select value={cf.relatorio_email} onChange={e => setCf({ ...cf, relatorio_email: e.target.value })} className={inp}>
                      <option value="" className="bg-[#0B1120]">Não enviar</option>
                      <option value="semanal" className="bg-[#0B1120]">Semanal (toda segunda)</option>
                      <option value="mensal" className="bg-[#0B1120]">Mensal (todo dia 1)</option>
                    </select>
                  </div>
                  {modal.tipo === 'cliente' && cf.email && (
                    <div className="col-span-2 flex items-end">
                      <button type="button" onClick={() => enviarRelatorioTeste(modal.cliente.id)} disabled={enviandoRelatorio}
                        className="w-full px-3 py-2.5 rounded-xl border border-white/10 text-xs font-black uppercase text-slate-300 hover:bg-white/5 inline-flex items-center justify-center gap-2 disabled:opacity-40">
                        {enviandoRelatorio ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />} Enviar relatório agora
                      </button>
                    </div>
                  )}
                  <div className="col-span-2 md:col-span-4"><label className={lbl}>Observações</label><input value={cf.observacoes} onChange={e => setCf({ ...cf, observacoes: e.target.value })} className={inp} /></div>
                </div>
              </section>
            )}

            {mostrarVeiculo && (
              <section>
                <p className="text-[11px] font-black uppercase tracking-widest text-sky-400 mb-2">Veículo e rastreador</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div><label className={lbl}>Placa</label><input value={vf.placa} onChange={e => setVf({ ...vf, placa: mascaraPlaca(e.target.value) })} className={`${inp} uppercase tracking-wider font-black`} placeholder="ABC1D23" /></div>
                  <div>
                    <label className={lbl}>Tipo</label>
                    <select value={vf.tipo} onChange={e => setVf({ ...vf, tipo: e.target.value, ...(modal?.tipo === 'instalacao' ? { alimentacao_pela_chave: e.target.value === 'moto' } : {}) })} className={inp}>
                      {TIPOS.map(([k, n]) => <option key={k} value={k} className="bg-[#0B1120]">{n}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2"><label className={lbl}>Descrição</label><input value={vf.descricao} onChange={e => setVf({ ...vf, descricao: e.target.value })} className={inp} placeholder="Gol prata 2015" /></div>
                  {estoque.some(e => e.tipo === 'rastreador' && e.imei) && (
                    <div className="col-span-2 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2">
                      <label className={lbl}>Puxar rastreador do estoque</label>
                      <select value="" onChange={e => {
                        const it = estoque.find(x => x.id === Number(e.target.value));
                        if (it) setVf({ ...vf, imei: it.imei || '', modelo_rastreador: it.modelo || vf.modelo_rastreador, chip_numero: it.chip_numero || vf.chip_numero, chip_operadora: it.chip_operadora || vf.chip_operadora });
                      }} className={inp}>
                        <option value="" className="bg-[#0B1120]">Escolher do estoque ({estoque.filter(e => e.tipo === 'rastreador' && e.imei).length} disponível)…</option>
                        {estoque.filter(e => e.tipo === 'rastreador' && e.imei).map(it => (
                          <option key={it.id} value={it.id} className="bg-[#0B1120]">{it.modelo || 'Rastreador'} · IMEI {it.imei}{it.chip_numero ? ` · chip ${it.chip_numero}` : ''}</option>
                        ))}
                      </select>
                      {estoque.some(e => e.tipo === 'chip') && (
                        <select value={chipEstoqueId ?? ''} onChange={e => {
                          const it = estoque.find(x => x.id === Number(e.target.value));
                          setChipEstoqueId(it ? it.id : null);
                          if (it) setVf({ ...vf, chip_numero: it.chip_numero || vf.chip_numero, chip_operadora: it.chip_operadora || vf.chip_operadora });
                        }} className={inp}>
                          <option value="" className="bg-[#0B1120]">Chip avulso do estoque (opcional)…</option>
                          {estoque.filter(e => e.tipo === 'chip').map(it => (
                            <option key={it.id} value={it.id} className="bg-[#0B1120]">{it.chip_numero || it.iccid}{it.chip_operadora ? ` · ${it.chip_operadora}` : ''}</option>
                          ))}
                        </select>
                      )}
                      <p className="text-[10px] text-slate-500">Ao salvar, o item sai do estoque e fica como instalado nesta placa.</p>
                    </div>
                  )}
                  <div className="col-span-2"><label className={lbl}>IMEI do rastreador</label><div className="flex gap-2"><input value={vf.imei} onChange={e => setVf({ ...vf, imei: e.target.value.replace(/\D/g, '').slice(0, 17) })} className={`${inp} font-mono`} inputMode="numeric" placeholder="15 números da etiqueta" /><BotaoLerCodigo tipo="imei" onLer={imei => setVf(f => ({ ...f, imei }))} /></div></div>
                  <div className="col-span-2"><label className={lbl}>Modelo do rastreador</label><input value={vf.modelo_rastreador} onChange={e => setVf({ ...vf, modelo_rastreador: e.target.value })} className={inp} placeholder="Ex.: GT06, J16, ST310U" /></div>
                  <div className="col-span-2"><label className={lbl}>Número do chip</label><input value={vf.chip_numero} onChange={e => setVf({ ...vf, chip_numero: e.target.value })} className={inp} inputMode="tel" /></div>
                  <div><label className={lbl}>Operadora</label><input value={vf.chip_operadora} onChange={e => setVf({ ...vf, chip_operadora: e.target.value })} className={inp} placeholder="Vivo, Claro, Arqia…" /></div>
                  <div><label className={lbl}>Alerta acima de (km/h)</label><input value={vf.limite_velocidade} onChange={e => setVf({ ...vf, limite_velocidade: e.target.value.replace(/\D/g, '').slice(0, 3) })} className={inp} inputMode="numeric" placeholder="vazio = sem" /></div>
                  <div><label className={lbl}>Consumo médio (km/l)</label><input value={vf.consumo} onChange={e => setVf({ ...vf, consumo: e.target.value.replace(/[^\d,.]/g, '').slice(0, 5) })} className={inp} inputMode="decimal" placeholder="ex.: 11 (relatório de combustível)" /></div>
                  <div className="col-span-2 rounded-xl border border-white/10 p-3 space-y-2">
                    <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                      <input type="checkbox" checked={vf.horarioAtivo} onChange={e => setVf({ ...vf, horarioAtivo: e.target.checked })} className="accent-sky-400 w-4 h-4" />
                      Avisar uso fora do horário permitido
                    </label>
                    {vf.horarioAtivo && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((n, d) => (
                          <button key={n} type="button" onClick={() => setVf({ ...vf, horarioDias: vf.horarioDias.includes(d) ? vf.horarioDias.filter(x => x !== d) : [...vf.horarioDias, d] })}
                            className={`w-10 py-1 rounded-full border text-[10px] font-black ${vf.horarioDias.includes(d) ? 'border-sky-400 text-sky-300 bg-sky-500/10' : 'border-white/10 text-slate-500'}`}>{n}</button>
                        ))}
                        <input type="time" value={vf.horarioIni} onChange={e => setVf({ ...vf, horarioIni: e.target.value })} className={`${inp} !w-28 [color-scheme:dark]`} />
                        <span className="text-slate-500 text-xs">até</span>
                        <input type="time" value={vf.horarioFim} onChange={e => setVf({ ...vf, horarioFim: e.target.value })} className={`${inp} !w-28 [color-scheme:dark]`} />
                      </div>
                    )}
                  </div>
                  <div><label className={lbl}>Instalado em</label><input type="date" value={vf.instalado_em} onChange={e => setVf({ ...vf, instalado_em: e.target.value })} className={`${inp} [color-scheme:dark]`} /></div>
                  <div className="col-span-2">
                    <label className={lbl}>Hodômetro atual (km do painel)</label>
                    <input value={vf.odometro} onChange={e => setVf({ ...vf, odometro: e.target.value.replace(/\D/g, '').slice(0, 7) })} className={inp} inputMode="numeric" placeholder="Ex.: 85400 — depois soma sozinho" />
                  </div>
                  <div className="col-span-2">
                    <label className={lbl}>Grupo (opcional)</label>
                    <input value={vf.grupo} onChange={e => setVf({ ...vf, grupo: e.target.value })} className={inp} list="grupos-rastreio" placeholder="Ex.: Entregas, Diretoria" />
                    <datalist id="grupos-rastreio">{gruposExistentes.map(g => <option key={g} value={g} />)}</datalist>
                  </div>
                  <div><label className={lbl}>Instalador</label><input value={vf.instalado_por} onChange={e => setVf({ ...vf, instalado_por: e.target.value })} className={inp} /></div>
                  <label className={`col-span-2 flex items-center gap-2 text-sm text-slate-300 mt-5 ${planoVeiculo ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                    <input type="checkbox" checked={planoVeiculo ? planoVeiculo.bloqueio : vf.tem_bloqueio} disabled={!!planoVeiculo} onChange={e => setVf({ ...vf, tem_bloqueio: e.target.checked })} className="accent-sky-400 w-4 h-4 disabled:opacity-60" />
                    <span>Relé de bloqueio instalado{planoVeiculo && <span className="block text-[11px] text-slate-500">Definido pelo plano {planoVeiculo.nome}{planoVeiculo.bloqueio ? ' (com bloqueio)' : ' (sem bloqueio)'}. Para mudar, troque o plano do cliente.</span>}</span>
                  </label>
                  <label className="col-span-2 flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={vf.alimentacao_pela_chave} onChange={e => setVf({ ...vf, alimentacao_pela_chave: e.target.checked })} className="accent-sky-400 w-4 h-4 mt-0.5" />
                    <span>Rastreador ligado pela chave (moto) <span className="block text-[11px] text-slate-500">Positivo junto com a chave e terra na lata: o rastreador só liga com a chave virada e guarda a última posição ao desligar. Não gera alerta de bateria cortada nem de rastreador sem sinal quando o veículo desliga.</span></span>
                  </label>
                  <label className="col-span-2 flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={vf.ignicao_virtual} onChange={e => setVf({ ...vf, ignicao_virtual: e.target.checked })} className="accent-sky-400 w-4 h-4 mt-0.5" />
                    <span>Ignição virtual <span className="block text-[11px] text-slate-500">Para carro de partida por botão (sem chave) ou sem o fio de pós-chave ligado: considera ligado quando anda e desligado após 4 min parado. Ajuste o intervalo do aparelho para 30 s nos dois estados.</span></span>
                  </label>
                  <FotosInstalacao ficam={fotosFicam} novas={fotosNovas} onFicam={setFotosFicam} onNovas={setFotosNovas}
                    onRemover={f => setFotosRemovidas(r => [...r, f])} />
                </div>
              </section>
            )}

            {erro && <p className="mt-4 text-sm font-bold text-red-400">{erro}</p>}

            <div className="flex flex-wrap gap-2 mt-5">
              {modal.tipo === 'veiculo' && modal.veiculo.status === 'ativo' && (
                <button onClick={() => desativarVeiculo(modal.veiculo)} className="px-4 py-3 rounded-xl border border-red-500/30 text-red-400 text-xs font-black uppercase hover:bg-red-500/10">Desativar veículo</button>
              )}
              {modal.tipo === 'cliente' && podeBloquear && (
                <button onClick={() => excluirCliente(modal.cliente)} className="px-4 py-3 rounded-xl text-red-400/80 text-xs font-black uppercase hover:bg-red-500/10 inline-flex items-center gap-1"><Trash2 size={13} /> Excluir cliente</button>
              )}
              {modal.tipo === 'veiculo' && podeBloquear && (
                <button onClick={() => excluirVeiculo(modal.veiculo)} className="px-4 py-3 rounded-xl text-red-400/80 text-xs font-black uppercase hover:bg-red-500/10 inline-flex items-center gap-1"><Trash2 size={13} /> Excluir de vez</button>
              )}
              <button onClick={() => setModal(null)} disabled={salvando} className="ml-auto px-5 py-3 rounded-xl bg-white/5 border border-white/10 text-xs font-black uppercase">Cancelar</button>
              <button onClick={salvar} disabled={salvando} className="px-6 py-3 rounded-xl bg-sky-400 text-[#0B1120] text-xs font-black uppercase disabled:opacity-50 inline-flex items-center gap-2">
                {salvando && <Loader2 size={14} className="animate-spin" />} Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Card({ label, valor, cor }: { label: string; valor: string; cor?: string }) {
  return (
    <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
      <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">{label}</p>
      <p className={`text-xl md:text-2xl font-black ${cor || 'text-white'}`}>{valor}</p>
    </div>
  );
}
