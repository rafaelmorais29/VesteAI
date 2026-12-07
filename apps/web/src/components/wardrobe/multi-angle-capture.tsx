'use client';

import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertTriangle,
  Info,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PhotoCamera } from '@/components/ui/photo-camera';

export type AngleType = 'front' | 'back' | 'left' | 'right' | 'detail';

export interface PhotoSlot {
  id: string;
  angle: AngleType;
  file?: File;
  previewUrl?: string;
  label: string;
  instruction: string;
  isRequired: boolean;
  isDetail?: boolean;
}

interface MultiAngleCaptureProps {
  category: string;
  slots: Record<string, PhotoSlot>;
  onChange: (slots: Record<string, PhotoSlot>) => void;
  additionalPhotos: PhotoSlot[];
  onAdditionalChange: (photos: PhotoSlot[]) => void;
}

export function getCategoryAngleConfigs(category: string): Array<{
  angle: AngleType;
  label: string;
  instruction: string;
  isRequired: boolean;
}> {
  switch (category) {
    case 'footwear':
      return [
        {
          angle: 'front',
          label: 'Frente (Bico e peito do pé)',
          instruction: 'Fotografe de frente com iluminação uniforme, mostrando o bico e amarração.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Traseira (Calcanhar)',
          instruction: 'Fotografe a parte posterior mostrando o contraforte e a altura do cano.',
          isRequired: true,
        },
        {
          angle: 'left',
          label: 'Lateral Externa',
          instruction: 'Mostre o perfil lateral completo, a silhueta da sola e entressola.',
          isRequired: true,
        },
        {
          angle: 'right',
          label: 'Lateral Interna',
          instruction: 'Fotografe o lado oposto para capturar arcos e recortes internos.',
          isRequired: true,
        },
      ];
    case 'eyewear':
      return [
        {
          angle: 'front',
          label: 'Frente (Armação e lentes)',
          instruction:
            'Fotografe a armação aberta e de frente, com as lentes limpas e sem reflexo forte.',
          isRequired: true,
        },
        {
          angle: 'left',
          label: 'Lateral Esquerda (Haste)',
          instruction: 'Mostre a haste aberta em perfil, revelando dobradiça e curvatura.',
          isRequired: true,
        },
        {
          angle: 'right',
          label: 'Lateral Direita (Haste)',
          instruction: 'Fotografe o outro perfil para registrar a simetria da armação.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Por trás (Ponte e dobradiças)',
          instruction: 'Opcional: vista interna mostrando a ponte e os encaixes das hastes.',
          isRequired: false,
        },
      ];
    case 'bags':
      return [
        {
          angle: 'front',
          label: 'Frente (Painel principal)',
          instruction:
            'Fotografe a bolsa em pé, com alça visível e o painel frontal inteiro no quadro.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Costas (Fecho e costura)',
          instruction: 'Mostre o painel traseiro, fechos, zíperes e etiquetas.',
          isRequired: true,
        },
        {
          angle: 'left',
          label: 'Lateral Esquerda (Profundidade)',
          instruction: 'Perfil lateral mostrando a espessura da bolsa e a fixação da alça.',
          isRequired: true,
        },
        {
          angle: 'right',
          label: 'Lateral Direita (Profundidade)',
          instruction: 'Outro perfil lateral para fechar o volume em 360°.',
          isRequired: true,
        },
      ];
    case 'headwear':
      return [
        {
          angle: 'front',
          label: 'Frente (Painel frontal e viseira)',
          instruction:
            'Centralize a frente do boné e deixe a aba inteira visível, com espaço em volta.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Costas (Ajuste e fecho)',
          instruction: 'Mostre a faixa traseira, ajuste, fivela ou tira perfurada.',
          isRequired: true,
        },
        {
          angle: 'left',
          label: 'Lateral Esquerda',
          instruction: 'Perfil mostrando a altura da copa e a curvatura da viseira.',
          isRequired: false,
        },
        {
          angle: 'right',
          label: 'Lateral Direita',
          instruction: 'Outro perfil para registrar costuras laterais.',
          isRequired: false,
        },
      ];
    case 'jewelry':
      return [
        {
          angle: 'front',
          label: 'Frente (Peça inteira)',
          instruction:
            'Fotografe a peça centralizada, sem reflexos duros, mostrando o desenho completo.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Costas (Fecho e gravura)',
          instruction: 'Opcional: fecho, engaste ou gravura do verso.',
          isRequired: false,
        },
        {
          angle: 'left',
          label: 'Lateral (Espessura)',
          instruction: 'Opcional: perfil mostrando relevo e espessura da peça.',
          isRequired: false,
        },
        {
          angle: 'right',
          label: 'Outro Ângulo',
          instruction: 'Opcional: perspectiva complementar (ex.: sobre a algema).',
          isRequired: false,
        },
      ];
    case 'accessories':
      return [
        {
          angle: 'front',
          label: 'Frente / Principal',
          instruction: 'Fotografe a peça de frente, centralizada e em fundo neutro.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Costas / Traseira',
          instruction: 'Fotografe a face traseira, fechos ou detalhes posteriores.',
          isRequired: false,
        },
        {
          angle: 'left',
          label: 'Lateral',
          instruction: 'Mostre a espessura, haste ou profundidade do acessório.',
          isRequired: false,
        },
        {
          angle: 'right',
          label: 'Outro Ângulo / Alça',
          instruction: 'Complemente com o outro lado ou perspectiva complementar.',
          isRequired: false,
        },
      ];
    default: // tops, bottoms, dresses, outerwear
      return [
        {
          angle: 'front',
          label: 'Fotografia 1 — Frente',
          instruction:
            'Fotografe a peça de frente, estendida ou no cabide, sem cortar mangas ou barra.',
          isRequired: true,
        },
        {
          angle: 'back',
          label: 'Fotografia 2 — Costas',
          instruction:
            'Fotografe as costas preservando recortes, costuras, bolsos ou estampas traseiras.',
          isRequired: true,
        },
        {
          angle: 'left',
          label: 'Fotografia 3 — Lado Esquerdo',
          instruction:
            'Fotografe a lateral esquerda, mostrando espessura, caimento e recorte da manga.',
          isRequired: true,
        },
        {
          angle: 'right',
          label: 'Fotografia 4 — Lado Direito',
          instruction:
            'Fotografe a lateral direita para complementar a geometria completa.',
          isRequired: true,
        },
      ];
  }
}

export function MultiAngleCapture({
  category,
  slots,
  onChange,
  additionalPhotos,
  onAdditionalChange,
}: MultiAngleCaptureProps) {
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const additionalFileInput = useRef<HTMLInputElement | null>(null);
  const [cameraAngle, setCameraAngle] = useState<AngleType | null>(null);

  const configs = getCategoryAngleConfigs(category);

  const filledCount = configs.filter((c) => c.isRequired && Boolean(slots[c.angle]?.previewUrl || slots[c.angle]?.file)).length;
  const totalRequired = configs.filter((c) => c.isRequired).length;
  const hasRequiredViews = filledCount === totalRequired;

  function choosePhoto(angle: AngleType) {
    fileInputs.current[angle]?.click();
  }

  const handleFilePicked = (angle: AngleType, file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const existing = slots[angle];
    if (existing?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(existing.previewUrl);
    const cfg = configs.find((c) => c.angle === angle);

    onChange({
      ...slots,
      [angle]: {
        id: existing?.id || `slot-${angle}`,
        angle,
        file,
        previewUrl,
        label: cfg?.label || angle,
        instruction: cfg?.instruction || '',
        isRequired: cfg?.isRequired || false,
      },
    });
  };

  const handleRemove = (angle: AngleType) => {
    const current = slots[angle];
    if (current?.previewUrl && current.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(current.previewUrl);
    }
    const next = { ...slots };
    delete next[angle];
    onChange(next);
  };

  const handleAddAdditional = (file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const newSlot: PhotoSlot = {
      id: `detail-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      angle: 'detail',
      file,
      previewUrl,
      label: `Detalhe ${additionalPhotos.length + 1}`,
      instruction: 'Foto de detalhe (gola, botão, estampa ou textura).',
      isRequired: false,
      isDetail: true,
    };
    onAdditionalChange([...additionalPhotos, newSlot]);
  };

  const handleRemoveAdditional = (id: string) => {
    const item = additionalPhotos.find((p) => p.id === id);
    if (item?.previewUrl && item.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.previewUrl);
    }
    onAdditionalChange(additionalPhotos.filter((p) => p.id !== id));
  };

  return (
    <div className="space-y-5 rounded-2xl border border-primary/20 bg-primary/[0.02] p-4 sm:p-5">
      {/* Cabeçalho da etapa */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              3D
            </span>
            <h3 className="font-display text-lg font-semibold text-foreground">
              Fotos da peça para o provador
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            As fotos dos ângulos são aplicadas ao modelo da peça no provador. Use um fundo simples e luz uniforme.
          </p>
        </div>

        {/* Badge de status de fidelidade */}
        <div className="flex items-center gap-2">
          {hasRequiredViews ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> Vistas recomendadas disponíveis
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" /> Cobertura parcial ({filledCount}/{totalRequired} fotos)
            </span>
          )}
        </div>
      </div>

      {/* Grid de 4 ângulos principais */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {configs.map((config) => {
          const current = slots[config.angle];
          const hasPhoto = Boolean(current?.previewUrl || current?.file);

          return (
            <div
              key={config.angle}
              className={`relative flex flex-col justify-between rounded-xl border p-3 transition-all ${
                hasPhoto
                  ? 'border-emerald-500/40 bg-emerald-500/[0.02]'
                  : config.isRequired
                  ? 'border-dashed border-primary/30 bg-background hover:border-primary/60'
                  : 'border-dashed border-border bg-background/50'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 pb-2">
                  <span className="text-xs font-semibold text-foreground">
                    {config.label}
                  </span>
                  {hasPhoto ? (
                    <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600">
                      <CheckCircle2 className="h-3 w-3" /> Enviada
                    </span>
                  ) : config.isRequired ? (
                    <span className="text-[10px] font-medium text-amber-600 uppercase">
                      Requerida
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Opcional</span>
                  )}
                </div>

                {/* Área de preview ou upload */}
                {hasPhoto && current?.previewUrl ? (
                  <div className="group relative aspect-[3/4] w-full overflow-hidden rounded-lg border border-border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={current.previewUrl}
                      alt={config.label}
                      className={category === 'headwear' ? "h-full w-full object-contain" : "h-full w-full object-cover transition-transform group-hover:scale-105"}
                    />
                    <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-8 text-xs"
                        onClick={() => choosePhoto(config.angle)}
                      >
                        <RefreshCw className="mr-1 h-3 w-3" /> Substituir
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-8 w-8 p-0"
                        onClick={() => handleRemove(config.angle)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => choosePhoto(config.angle)}
                    className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 p-4 text-center transition-colors hover:bg-muted hover:border-primary/50"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Camera className="h-5 w-5" />
                    </div>
                    <span className="text-xs font-medium text-foreground">
                      Escolher foto
                    </span>
                  </button>
                )}

                {cameraAngle === config.angle ? (
                  <PhotoCamera mode="garment" framing={category === 'headwear' ? config.instruction : undefined}
                    onCancel={() => setCameraAngle(null)}
                    onChooseFile={() => { setCameraAngle(null); choosePhoto(config.angle); }}
                    onPhoto={(file) => { handleFilePicked(config.angle, file); setCameraAngle(null); }} />
                ) : (
                  <button type="button" className="mt-2 text-xs font-medium text-primary hover:underline"
                    onClick={() => setCameraAngle(config.angle)}>Tirar foto</button>
                )}

                <p className="mt-2 text-[11px] text-muted-foreground leading-snug">
                  {config.instruction}
                </p>
              </div>

              {/* Input escondido para o ângulo */}
              <input
                ref={(el) => {
                  fileInputs.current[config.angle] = el;
                }}
                type="file"
                accept="image/*,.heic,.heif"
                aria-label={`Arquivo da vista ${config.label.toLowerCase()}`}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) handleFilePicked(config.angle, file);
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Seção de Fotos Adicionais (Detalhes) */}
      <div className="border-t border-border/80 pt-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Fotografias Adicionais — Opcionais (Detalhes)
            </h4>
            <p className="text-[11px] text-muted-foreground">
              Golas, mangas, bordados, botões, etiquetas, estampas ou texturas de tecido.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => additionalFileInput.current?.click()}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Adicionar mais fotos
          </Button>
          <input
            ref={additionalFileInput}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) handleAddAdditional(file);
            }}
          />
        </div>

        {additionalPhotos.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2.5">
            {additionalPhotos.map((item, idx) => (
              <div
                key={item.id}
                className="group relative h-20 w-20 overflow-hidden rounded-lg border border-border bg-muted"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={`Detalhe ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveAdditional(item.id)}
                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive"
                  title="Remover detalhe"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Orientações para fotos de qualidade */}
      <div className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-[11px] text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="space-y-0.5">
          <p className="font-medium text-foreground">
            Dicas para uma melhor projeção no provador:
          </p>
          <p>
            • Use iluminação uniforme (evite sombras duras) · Mantenha a peça inteira visível · Fundo
            simples ou neutro · Evite cobrir detalhes com as mãos · Fotografe na mesma condição em todos os ângulos.
          </p>
        </div>
      </div>
    </div>
  );
}
