// Nível de verificação da sessão (claim "aal" do JWT do Supabase): 'aal1' = só senha,
// 'aal2' = senha + código do app autenticador. Só use DEPOIS de validar o token com
// auth.getUser(token) — aqui só lemos a claim, a assinatura já foi conferida lá.
export function aalDoToken(token: string | null | undefined): string | null {
  try {
    const payload = String(token || '').split('.')[1];
    if (!payload) return null;
    return JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).aal || null;
  } catch { return null; }
}
