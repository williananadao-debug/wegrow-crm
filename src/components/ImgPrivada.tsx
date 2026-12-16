"use client";
import type { ImgHTMLAttributes } from 'react';
import { useArquivoPrivado } from '@/lib/arquivoPrivado';

// <img> que funciona com arquivo de bucket privado (pede link temporário ao servidor).
export default function ImgPrivada({ src, className, alt = '', ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src?: string | null }) {
  const url = useArquivoPrivado(typeof src === 'string' ? src : null);
  if (!url) return <div className={`${className || ''} bg-white/5 animate-pulse`} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={className} {...rest} />;
}
