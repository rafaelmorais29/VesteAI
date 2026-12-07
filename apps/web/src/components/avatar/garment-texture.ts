'use client';

import { useEffect, useState } from 'react';
import * as THREE from 'three';

import { mediaUrl } from '@/lib/api';
import type { Garment } from '@/lib/types';

/**
 * Textura branca 1×1 usada como base enquanto a foto da peça não chega (ou
 * quando a peça não tem foto). Mantê-la sempre em `map` evita recompilar o
 * shader ao alternar entre "só cor cadastrada" e "foto aplicada" — three.js
 * não detecta sozinho a troca de `map` entre null e textura.
 */
export const WHITE_TEXTURE = (() => {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
})();

/**
 * Carrega o atlas visual gerado a partir da fotografia enviada da peça.
 *
 * Retorna `null` quando não há ativo (peça sem foto ou com processamento
 * falho): o provador usa então apenas a cor cadastrada, como antes — a falha
 * de rede nunca quebra a cena.
 */
export function useGarmentTexture(garment: Garment | null | undefined): THREE.Texture | null {
  const asset = garment?.asset;
  const url =
    asset && asset.status === 'completed' && asset.format === 'texture'
      && asset.provider === 'local-fabric' && asset.url
      ? `${mediaUrl(asset.url)}?v=${asset.version}`
      : null;

  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    if (!url) {
      setTexture(null);
      return undefined;
    }

    let cancelled = false;
    let loaded: THREE.Texture | null = null;

    new THREE.TextureLoader().load(
      url,
      (result) => {
        result.colorSpace = THREE.SRGBColorSpace;
        result.wrapS = THREE.RepeatWrapping;
        // Vertical: a foto estica ao longo da peça, sem repetição.
        result.wrapT = THREE.ClampToEdgeWrapping;
        // Sem offset: os UVs são baked por malha (cylindricalUv já coloca a
        // frente em u = 0.5, que é onde o atlas monta a foto frontal).
        // Um offset global aqui deslocaria TODAS as regiões (manga, perna,
        // calçado) e era uma das causas da textura "andando" na peça.
        if (cancelled) {
          result.dispose();
          return;
        }
        loaded = result;
        setTexture(result);
      },
      undefined,
      () => {
        if (!cancelled) setTexture(null);
      }
    );

    return () => {
      cancelled = true;
      setTexture(null);
      loaded?.dispose();
    };
  }, [url]);

  return texture;
}
