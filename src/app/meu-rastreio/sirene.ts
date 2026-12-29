"use client";
import { useEffect, useMemo, useRef } from 'react';

// Sirene do alerta sonoro (app do cliente). Gerada no próprio aparelho (Web Audio), sem arquivo de
// som: toca em volume alto até o cliente parar, e vibra no Android. O navegador só libera o som
// depois de um toque na tela, então o áudio é "destravado" no primeiro toque do cliente no app.
type Ctx = AudioContext & { webkitAudioContext?: never };

export function useSirene() {
  const ctx = useRef<AudioContext | null>(null);
  const tocando = useRef<{ osc: OscillatorNode; lfo: OscillatorNode; ganho: GainNode; vib?: number } | null>(null);

  const contexto = () => {
    if (!ctx.current) {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      ctx.current = new C() as Ctx;
    }
    if (ctx.current.state === 'suspended') void ctx.current.resume().catch(() => null);
    return ctx.current;
  };

  useEffect(() => {
    const destravar = () => { contexto(); };
    window.addEventListener('pointerdown', destravar, { once: true });
    return () => window.removeEventListener('pointerdown', destravar);
  }, []);

  return useMemo(() => {
    const parar = () => {
      const t = tocando.current;
      if (!t) return;
      try { t.osc.stop(); t.lfo.stop(); t.ganho.disconnect(); } catch { /* já parou */ }
      if (t.vib) clearInterval(t.vib);
      try { navigator.vibrate?.(0); } catch { /* sem vibração */ }
      tocando.current = null;
    };
    const tocar = (segundos?: number) => {
      const c = contexto();
      if (!c || tocando.current) return;
      // Sirene: tom que sobe e desce (600–1400 Hz) duas vezes por segundo.
      const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 1000;
      const lfo = c.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 2;
      const prof = c.createGain(); prof.gain.value = 400;
      lfo.connect(prof).connect(osc.frequency);
      const ganho = c.createGain(); ganho.gain.value = 0.6;
      osc.connect(ganho).connect(c.destination);
      osc.start(); lfo.start();
      let vib: number | undefined;
      try {
        navigator.vibrate?.([800, 400, 800, 400, 800]);
        vib = window.setInterval(() => navigator.vibrate?.([800, 400, 800, 400, 800]), 3600);
      } catch { /* sem vibração */ }
      tocando.current = { osc, lfo, ganho, vib };
      if (segundos) setTimeout(parar, segundos * 1000);
    };
    return { tocar: () => tocar(), testar: () => tocar(1.5), parar };
  }, []);
}
