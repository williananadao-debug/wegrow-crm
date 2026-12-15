// Escapa texto livre (nome de lead, empresa, item) antes de colocar em HTML de e-mail ou
// em janelas de impressão montadas com document.write.
export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
