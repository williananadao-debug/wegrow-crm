import { SupabaseClient } from '@supabase/supabase-js';
import { gerarJsonOpec } from '@/lib/opecIntegration';

// Monta os pacotes que a API /api/opec entrega pra OPEC. Fica aqui (e não dentro da rota)
// pra a tela de validação do admin (/admin/opec) enxergar EXATAMENTE o mesmo dado que a OPEC
// recebe — qualquer ajuste no formato vale pros dois.
export type FiltrosOpec = {
  codigoEmissora: string; status?: string; dataInicial?: string | null; dataFinal?: string | null;
  idJob?: string | null; numeroContrato?: string | null;
  /** Página de POR_PAGINA_GANHO (500) contratos, no modo ganho e por etapa (1 = os mais recentes). */
  pagina?: number | null;
};

// Antes era 100 por chamada (somando todas as emissoras da empresa): a Demais FM fecha ~130
// contratos por mês e os mais antigos do período ficavam de fora (07/12/2026). 500 cabe folgado
// no limite de resposta da Vercel (4,5 MB); passou disso, a OPEC pede ?pagina=2.
export const POR_PAGINA_GANHO = 500;

// status 'ganho' (padrão desde 02/11/2026): o contrato vai pra OPEC assim que o lead é marcado
// como ganho, sem esperar o job de produção chegar em "entregue". Qualquer outro status segue o
// modo antigo — filtra pelo estágio do job (stage).
export const STATUS_PADRAO_OPEC = 'ganho';

const COLS_JOB = 'id, titulo, stage, prioridade, deadline, created_at, audio_url, briefing, client_id, empresa_id, vendedor_nome, unidade, num_pi, data_inicio, data_fim, hora_inicio, hora_fim, itens_opec, agencia, cliente';
const refDoJob = (j: { briefing?: string | null }) => Number(/Ref:\s*LD-0*(\d+)/i.exec(j.briefing || '')?.[1]);

export async function montarPacotesOpec(supabaseAdmin: SupabaseClient, f: FiltrosOpec): Promise<any[]> {
    const codigoEmissora = f.codigoEmissora;
    const status = f.status || STATUS_PADRAO_OPEC;
    const dataInicial = f.dataInicial || null;
    const dataFinal = f.dataFinal || null;
    const idJob = f.idJob || null;
    const numeroContrato = f.numeroContrato || null;

        // Modo "ganho": parte dos contratos ganhos (data = fechado_em) e acha o job de cada um pelo
        // "Ref: LD-####" do briefing. Contrato ganho ainda sem job sai do mesmo jeito, com o bloco
        // producao vazio — o que a OPEC precisa (cliente, itens, faturas) vem do lead.
        const modoGanho = !numeroContrato && !idJob && status === 'ganho';
        let leadsGanhos: any[] = [];
        if (modoGanho) {
            let ql = supabaseAdmin.from('leads').select('*').eq('empresa_id', codigoEmissora).eq('status', 'ganho');
            if (dataInicial) ql = ql.gte('fechado_em', `${dataInicial}T00:00:00-03:00`);
            if (dataFinal) ql = ql.lte('fechado_em', `${dataFinal}T23:59:59.999-03:00`);
            const pag = Math.max(1, Math.floor(Number(f.pagina) || 1));
            const { data } = await ql.order('fechado_em', { ascending: false, nullsFirst: false }).order('id', { ascending: false })
                .range((pag - 1) * POR_PAGINA_GANHO, pag * POR_PAGINA_GANHO - 1);
            leadsGanhos = data || [];
            if (leadsGanhos.length === 0) return [];
        }

        let query = supabaseAdmin.from('jobs').select(COLS_JOB);
        query = query.eq('empresa_id', codigoEmissora);

        // 🚦 LÓGICA DE FILTROS INTELIGENTES
        if (numeroContrato) {
            const idLimpo = numeroContrato.replace(/\D/g, '');
            const { data: leadReferencia } = await supabaseAdmin
                .from('leads')
                .select('client_id')
                .eq('id', idLimpo)
                .single();

            if (leadReferencia && leadReferencia.client_id) {
                query = query.eq('client_id', leadReferencia.client_id);
            } else {
                return [];
            }
        } 
        else if (idJob) {
            query = query.eq('id', idJob);
        } 
        else if (modoGanho) {
            const clientesGanhos = [...new Set(leadsGanhos.map(l => l.client_id).filter(Boolean))];
            if (clientesGanhos.length === 0) query = query.eq('id', -1); // nenhum job possível; os contratos saem sem produção
            else query = query.in('client_id', clientesGanhos);
        }
        else {
            query = query.eq('stage', status);
            if (dataInicial) query = query.gte('created_at', dataInicial);
            if (dataFinal) query = query.lte('created_at', `${dataFinal}T23:59:59`);
        }

        // Por etapa (ex.: status=entregue) também pagina de 500 em 500 (?pagina=2...): era fixo em 100
        // e a OPEC recebia só os 100 mais recentes do período (relato do Moriel, 07/12/2026).
        const porEtapa = !modoGanho && !numeroContrato && !idJob;
        const pagEtapa = Math.max(1, Math.floor(Number(f.pagina) || 1));
        const ordenada = query.order('created_at', { ascending: false }).order('id', { ascending: false });
        const { data: jobsBuscados } = await (porEtapa
            ? ordenada.range((pagEtapa - 1) * POR_PAGINA_GANHO, pagEtapa * POR_PAGINA_GANHO - 1)
            : ordenada.limit(modoGanho ? 1000 : 100));

        let jobsProntos: any[] = jobsBuscados || [];
        // No modo ganho cada contrato vira 1 pacote: o job dele (o mais recente com a Ref) ou um
        // job "vazio" montado do próprio lead quando a produção ainda não tem job.
        let leadForcado: Map<any, any> | null = null;
        if (modoGanho) {
            const jobPorLead = new Map<number, any>();
            jobsProntos.forEach(j => { const r = refDoJob(j); if (r > 0 && !jobPorLead.has(r)) jobPorLead.set(r, j); });
            leadForcado = new Map();
            jobsProntos = leadsGanhos.map(l => {
                const job = jobPorLead.get(l.id) || {
                    id: null, titulo: null, stage: null, prioridade: null, deadline: null, created_at: null, audio_url: null,
                    briefing: null, client_id: l.client_id, empresa_id: l.empresa_id, vendedor_nome: l.vendedor_nome,
                    unidade: l.unidade, num_pi: l.num_pi, data_inicio: l.contrato_inicio, data_fim: l.contrato_fim,
                    hora_inicio: null, hora_fim: null, itens_opec: null, agencia: null, cliente: null,
                };
                leadForcado!.set(job, l);
                return job;
            });
        }

        if (jobsProntos.length === 0) {
            return [];
        }

        let contratosParaOpec = [];

        // Batch: busca todos leads e clientes de uma vez (evita N+1)
        const clientIds = [...new Set(jobsProntos.map(j => j.client_id).filter(Boolean))];
        let leadsMap: Record<number, any> = {};
        let clientesMap: Record<number, any> = {};

        // Load OPEC config from unidades table
        const { data: unidadesData } = await supabaseAdmin
            .from('unidades')
            .select('nome, config_opec')
            .eq('empresa_id', codigoEmissora);

        const configEmissoras: Record<string, any> = {};
        (unidadesData || []).forEach((u: any) => {
            if (u.config_opec && u.nome) configEmissoras[u.nome] = u.config_opec;
        });
        const finalConfig = Object.keys(configEmissoras).length > 0 ? configEmissoras : undefined;

        // Job → lead pelo "Ref: LD-####" gravado no briefing na hora que a venda fecha. Antes
        // todo job pegava o lead MAIS RECENTE do cliente (leadsMap), o que entregava dados de
        // outro contrato pra cliente com mais de uma venda (validação 21/09/2026: 34 de 88 jobs
        // entregues vinham com o contrato errado). O lead mais recente segue como fallback.
        const idsRef = [...new Set(jobsProntos
            .map(refDoJob)
            .filter(n => Number.isFinite(n) && n > 0))];
        const leadPorRef: Record<number, any> = {};
        if (idsRef.length > 0) {
            const { data: leadsRef } = await supabaseAdmin.from('leads').select('*').eq('empresa_id', codigoEmissora).in('id', idsRef);
            (leadsRef || []).forEach(l => { leadPorRef[l.id] = l; });
        }

        // CPF do vendedor (o gabarito exige; antes ia sempre o placeholder 000.000.000-00)
        // Primeiro pelo dono do contrato (leads.user_id); o nome digitado no job/lead nem sempre bate
        // com o nome do perfil (validação 30/10/2026), então o nome fica só como segunda tentativa.
        const { data: perfisData } = await supabaseAdmin.from('profiles').select('id, nome, cpf').eq('empresa_id', codigoEmissora);
        const norm = (t: string) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
        const cpfPorNome: Record<string, string> = {};
        const cpfPorId: Record<string, string> = {};
        (perfisData || []).forEach((pf: any) => {
            if (!pf.cpf) return;
            cpfPorId[pf.id] = pf.cpf;
            if (pf.nome) cpfPorNome[norm(pf.nome)] = pf.cpf;
        });

        if (clientIds.length > 0) {
            const [{ data: leadsData }, { data: clientesData }] = await Promise.all([
                supabaseAdmin.from('leads').select('*').in('client_id', clientIds).order('created_at', { ascending: false }),
                supabaseAdmin.from('clientes').select('*').in('id', clientIds),
            ]);
            if (leadsData) {
                leadsData.forEach(l => { if (!leadsMap[l.client_id]) leadsMap[l.client_id] = l; });
            }
            if (clientesData) {
                clientesData.forEach(c => { clientesMap[c.id] = c; });
            }
        }

        for (const job of jobsProntos) {
            const refId = leadForcado?.get(job)?.id ?? refDoJob(job);
            // Briefing aponta pra um contrato (Ref: LD-####) que não existe mais: NÃO cai no "lead mais
            // recente do cliente" — isso entregava os dados de OUTRO contrato como se fossem desse job.
            // Só usa o fallback quando o briefing não tem referência (jobs antigos/manuais).
            const temRef = Number.isFinite(refId) && refId > 0;
            const leadData = leadForcado?.get(job) || (temRef ? (leadPorRef[refId] || null) : (job.client_id ? (leadsMap[job.client_id] || null) : null));
            const clienteData = job.client_id ? (clientesMap[job.client_id] || null) : null;

            let opecData: any[] = [{}];
            try {
                 // leadsMap guarda só 1 lead por client_id (o mais recente) — cliente com
                 // job em mais de uma rádio ia usar a unidade desse lead "genérico" pra
                 // identificar a emissora em TODOS os jobs dele, mesmo os de outra rádio.
                 // job.unidade é o dado certo (é do próprio job), tem prioridade aqui.
                 if (leadData) {
                     // Período: o do contrato, ou o do job quando o contrato ficou sem datas (senão os
                     // itens saíam sem distribuição de spots)
                     const leadParaOpec = {
                         ...leadData,
                         unidade: job.unidade || leadData.unidade,
                         contrato_inicio: leadData.contrato_inicio || job.data_inicio || null,
                         contrato_fim: leadData.contrato_fim || job.data_fim || null,
                     };
                     const nomeVendedor = job.vendedor_nome || leadData.vendedor_nome;
                     const cpfVendedor = cpfPorId[leadData.user_id] || cpfPorNome[norm(nomeVendedor)];
                     opecData = gerarJsonOpec(leadParaOpec, clienteData || {}, { nome: nomeVendedor, cpf: cpfVendedor }, finalConfig);
                 }
            } catch(e) { console.error('[opec] gerarJsonOpec error:', e); }
            
            const pacoteFinal = {
                ...opecData[0],
                // "cliente" da raiz é sobrescrito pelo bloco detalhado abaixo (contrato documentado em
                // docs/api-opec.md) — o nome em texto do gabarito legado segue em cliente_nome.
                ...(opecData[0]?.cliente ? { cliente_nome: opecData[0].cliente } : {}),
                // Job sem lead vinculado não tem contrato pra montar o gabarito — sinaliza em vez
                // de entregar um pacote sem os campos raiz sem explicação.
                ...(leadData ? {} : { dados_incompletos: true, aviso: temRef ? `Contrato LD-${String(refId).padStart(4, '0')} referenciado no briefing não existe mais — campos do gabarito OPEC indisponíveis.` : 'Job sem contrato (lead) vinculado — campos do gabarito OPEC indisponíveis.' }),
                // 👇 NOVIDADE: Identificação de quem é o dono do dado 👇
                origem: {
                    codigo_emissora: job.empresa_id || null,
                    sistema_gerador: "WeGrow",
                    ambiente: "producao"
                },
                producao: {
                    id_job: job.id,
                    titulo_referencia: job.titulo,
                    status: job.stage,
                    prioridade: job.prioridade,
                    deadline_producao: job.deadline,
                    data_criacao_job: job.created_at,
                    data_liberacao_opec: new Date().toISOString(),
                    arquivo_audio_url: job.audio_url || null,
                    roteiro_locucao: job.briefing 
                },
                veiculacao: {
                    num_pi: job.num_pi || leadData?.num_pi || null,
                    data_inicio: job.data_inicio || leadData?.contrato_inicio || null,
                    data_fim: job.data_fim || leadData?.contrato_fim || null,
                    hora_inicio: job.hora_inicio || null,
                    hora_fim: job.hora_fim || null,
                    tabela_unidade: job.unidade || leadData?.unidade || 'Não informada',
                    itens_midia: job.itens_opec || leadData?.itens || []
                },
                comercial: {
                    id_lead: leadData?.id || null,
                    codigo_contrato: leadData ? `LD-${String(leadData.id).padStart(4, '0')}` : null,
                    vendedor: job.vendedor_nome || leadData?.vendedor_nome || 'Não informado',
                    valor_total: leadData?.valor_total || 0,
                    desconto_aplicado: leadData?.desconto || 0,
                    parcelas: leadData?.parcelas || 1,
                    primeiro_vencimento: leadData?.vencimento || null,
                    status_contrato: leadData?.status || null,
                    data_fechamento: leadData?.fechado_em || null,
                    contrato_assinado: Boolean(leadData?.docuseal_assinado || leadData?.contrato_manual_url),
                },
                cliente: {
                    id_cliente: clienteData?.id || job.client_id || null,
                    // Nome fantasia e razão social vêm dos campos próprios do cadastro; o nome da
                    // empresa (nome_empresa) só entra quando eles estão vazios.
                    // Em maiúsculas, como os demais nomes que o OPEC recebe (o cadastro fica como está)
                    nome_fantasia: String(clienteData?.nome_fantasia?.trim() || job.cliente || clienteData?.nome_empresa || leadData?.empresa || 'Não Informado').toLocaleUpperCase('pt-BR'),
                    razao_social: String(clienteData?.razao_social?.trim() || clienteData?.nome_empresa || leadData?.empresa || 'Não Informado').toLocaleUpperCase('pt-BR'),
                    cnpj: clienteData?.cnpj || leadData?.cnpj || null,
                    telefone_whatsapp: clienteData?.telefone || leadData?.telefone || null,
                    telefone_fixo: String(clienteData?.telefone_fixo || '').trim() || null,
                    email: String(clienteData?.email || leadData?.email || '').trim().toLowerCase() || null,
                    cidade: clienteData?.cidade || leadData?.cidade || null,
                    cep: String(clienteData?.cep || '').replace(/\D/g, '') || null,
                    agencia: job.agencia || (leadData?.tipo === 'Agência' ? leadData?.empresa : null)
                }
            };

            contratosParaOpec.push(pacoteFinal);
        }

        return contratosParaOpec;
}
