'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export function PhotoCamera({ onPhoto, onCancel, onChooseFile, mode = 'portrait', framing }: {
  mode?: 'portrait' | 'garment';
  framing?: string;
  onPhoto: (photo: File) => void;
  onCancel: () => void;
  onChooseFile: () => void;
}) {
  const portrait = mode === 'portrait';
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | undefined;
    const element = video.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('A câmera está indisponível neste navegador. Você pode escolher uma foto.');
      return;
    }
    void navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: portrait ? 'user' : 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 960 },
      },
      audio: false,
    }).then((result) => {
      if (!alive || !element) {
        result.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = result;
      element.srcObject = result;
      return element.play();
    }).catch(() => {
      stream?.getTracks().forEach((track) => track.stop());
      if (alive) setError('A câmera não abriu. Confira a permissão ou escolha uma foto.');
    });
    return () => {
      alive = false;
      stream?.getTracks().forEach((track) => track.stop());
      if (element) element.srcObject = null;
    };
  }, [portrait]);

  function capture() {
    const element = video.current;
    if (!element || !element.videoWidth || !element.videoHeight) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(element.videoWidth, element.videoHeight));
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      setError('A captura está indisponível neste navegador.');
      return;
    }

    setBusy(true);
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (blob) onPhoto(new File([blob], portrait ? 'retrato.jpg' : 'peca.jpg', { type: 'image/jpeg' }));
      else setError('Não foi possível tirar a foto. Tente novamente ou escolha um arquivo.');
      setBusy(false);
    }, 'image/jpeg', 0.92);
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-3">
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p>
        : <p className="text-sm">{ready ? (framing ?? (portrait ? 'Olhe de frente com a câmera à altura dos olhos. Enquadre o rosto inteiro e o cabelo.' : 'Enquadre a peça inteira, incluindo gola, mangas e barra.')) : 'Abrindo a câmera…'}</p>}
      <video ref={video} autoPlay playsInline muted aria-label="Prévia da câmera"
        onLoadedData={() => setReady(true)}
        className={`mx-auto max-h-[45vh] max-w-full rounded-lg bg-muted ${error ? 'hidden' : 'block'}`} />
      <div className="flex flex-wrap gap-2">
        {error ? <Button type="button" size="sm" variant="outline" onClick={onChooseFile}>Escolher na galeria</Button>
          : <Button type="button" size="sm" disabled={!ready} loading={busy} onClick={capture}>{portrait ? 'Capturar retrato' : 'Capturar foto'}</Button>}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>Cancelar câmera</Button>
      </div>
    </div>
  );
}
