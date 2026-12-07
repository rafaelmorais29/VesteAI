'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Images, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';

interface GarmentPhotoPickerProps {
  file: File | null;
  onChange: (file: File | null) => void;
  hint?: string;
}

/**
 * Foto da peça: dois caminhos explícitos (câmera do celular e galeria) mais
 * arrastar-e-soltar no desktop. O arquivo só sai do navegador quando a peça é
 * salva — antes disso a prévia é local, via `URL.createObjectURL`.
 */
export function GarmentPhotoPicker({ file, onChange, hint }: GarmentPhotoPickerProps) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function accept(list: FileList | null) {
    setError(null);
    const next = list?.[0];
    if (!next) return;
    if (!next.type.startsWith('image/')) {
      setError('Escolha um arquivo de imagem (JPG, PNG ou WebP).');
      return;
    }
    if (next.size > 20 * 1024 * 1024) {
      setError('A imagem passa de 20 MB. Tire uma foto menor ou reduza a resolução.');
      return;
    }
    onChange(next);
  }

  const inputProps = {
    type: 'file',
    accept: 'image/*',
    className: 'sr-only',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      accept(event.target.files);
      event.target.value = '';
    },
  } as const;

  return (
    <div>
      <div className="mb-1.5 flex max-w-md items-center justify-between">
        <span className="text-sm font-medium">Foto da peça</span>
        <span className="text-xs text-muted-foreground">opcional</span>
      </div>

      <input ref={cameraInput} {...inputProps} capture="environment" aria-label="Tirar foto da peça" />
      <input ref={galleryInput} {...inputProps} aria-label="Escolher foto da galeria" />

      {preview ? (
        <div className="relative max-w-sm overflow-hidden rounded-xl border border-border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview}
            alt="Prévia da foto da peça"
            className="aspect-[4/3] w-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/65 to-transparent px-3 pb-2.5 pt-6">
            <span className="truncate text-xs text-white/90">{file?.name}</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => galleryInput.current?.click()}
                className="rounded-md bg-white/15 p-1.5 text-white backdrop-blur transition-colors hover:bg-white/25"
                aria-label="Trocar foto"
              >
                <Images className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => cameraInput.current?.click()}
                className="rounded-md bg-white/15 p-1.5 text-white backdrop-blur transition-colors hover:bg-white/25"
                aria-label="Tirar outra foto"
              >
                <Camera className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onChange(null)}
                className="rounded-md bg-white/15 p-1.5 text-white backdrop-blur transition-colors hover:bg-destructive"
                aria-label="Remover foto"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              accept(event.dataTransfer.files);
            }}
            className={[
              'max-w-md rounded-xl border border-dashed p-4 transition-colors',
              dragging ? 'border-primary bg-primary/5' : 'border-border bg-muted/40',
            ].join(' ')}
          >
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <ImagePlus className="h-5 w-5" />
            </span>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Fotografe a peça estendida, com boa luz e o fundo mais neutro possível. A imagem
              fica salva no seu guarda-roupa.
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => cameraInput.current?.click()}>
              <Camera className="mr-2 h-4 w-4" />
              Tirar foto
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => galleryInput.current?.click()}
            >
              <Images className="mr-2 h-4 w-4" />
              Escolher da galeria
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            No computador, a câmera abre pelo seletor de arquivos. Você também pode arrastar a
            imagem para esta área.
          </p>
        </div>
      )}

      {error && (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {hint && !error && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
