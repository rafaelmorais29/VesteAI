'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Info, Loader2, RotateCcw, Ruler, Save, Shirt, Smile } from 'lucide-react';

import { PhotoCamera } from '@/components/ui/photo-camera';
import { AvatarCanvas, type AvatarView } from '@/components/avatar/avatar-canvas';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { getSession } from '@/lib/auth';
import {
  BODY_TYPES,
  type AvatarAppearance,
  faceAssetPath,
  type AvatarBodyShape,
  DEFAULT_AVATAR,
  SKIN_TONES,
  estimateFromHeightWeight,
  profileToDraft,
  toRig,
  type AvatarBodyType,
  type AvatarDraft,
  type AvatarProfile,
} from '@/lib/avatar';

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

interface MetricFieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  /** Passo do slider (padrão 1). Usado em valores fracionários como 46.5. */
  step?: number;
  onChange: (value: number) => void;
  help?: string;
}

function MetricField({ id, label, value, min, max, unit, step = 1, onChange, help }: MetricFieldProps) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id={`${id}-number`}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next)) onChange(clamp(next, min, max));
            }}
            className="h-8 w-16 rounded-md border border-input bg-background px-2 text-right text-sm tabular-nums"
          />
          <span className="text-xs text-muted-foreground">{unit}</span>
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-2 w-full accent-[hsl(var(--primary))]"
      />
      {help && <p className="mt-1 text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

export default function AvatarPage() {
  const [draft, setDraft] = useState<AvatarDraft>(DEFAULT_AVATAR);
  const [avatarId, setAvatarId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [facePending, setFacePending] = useState<{ file: File; previewUrl: string; reuseExisting: boolean; converted: boolean } | null>(null);
  const [faceBusy, setFaceBusy] = useState(false);
  const [faceError, setFaceError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [avatarView, setAvatarView] = useState<AvatarView | null>(null);
  const [viewRevision, setViewRevision] = useState(0);
  const galleryInput = useRef<HTMLInputElement>(null);
  const previewUrl = useRef<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const rig = useMemo(() => toRig(draft), [draft]);
  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
  }, []);

  useEffect(() => {
    const token = getSession().accessToken;
    if (!token) return;
    api.setToken(token);

    let active = true;
    api
      .get<AvatarProfile[]>('/users/me/avatars')
      .then((profiles) => {
        if (!active) return;
        const profile = profiles.find((item) => item.is_default) ?? profiles[0];
        if (profile) {
          setAvatarId(profile.id);
          setDraft(profileToDraft(profile));
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Falha ao carregar o avatar.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  function update<K extends keyof AvatarDraft>(key: K, value: AvatarDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice(null);
  }

  // Proporção tronco × pernas e comprimento da perna são a mesma medida vistos
  // de dois lados (% da altura × centímetros). Os dois campos e o rig usam os
  // dois números, então sempre que um muda o outro acompanha.
  function updateLegProportion(value: number) {
    setDraft((current) => ({
      ...current,
      leg_proportion: value,
      leg_length_cm: clamp(Math.round((current.height_cm * value) / 100), 55, 105),
    }));
    setNotice(null);
  }

  function updateLegLength(value: number) {
    setDraft((current) => ({
      ...current,
      leg_length_cm: value,
      leg_proportion: Math.round(
        clamp((value / current.height_cm) * 100, 42, 58) * 10
      ) / 10,
    }));
    setNotice(null);
  }

  function updateHeight(value: number) {
    setDraft((current) => ({
      ...current,
      height_cm: value,
      // Mantém a proporção salva: a perna acompanha a nova altura.
      leg_length_cm: clamp(Math.round((value * current.leg_proportion) / 100), 55, 105),
    }));
    setNotice(null);
  }

  function updateWeight(weight_kg: number) {
    setDraft((current) => {
      const { height_cm, body_type, body_shape } = current;
      const previous = estimateFromHeightWeight(height_cm, current.weight_kg, body_type, body_shape);
      const next = estimateFromHeightWeight(height_cm, weight_kg, body_type, body_shape);
      const adjusted = { ...current, weight_kg };
      const fields = ['shoulders_cm', 'chest_cm', 'waist_cm', 'hips_cm', 'neck_cm', 'bicep_cm', 'thigh_cm', 'calf_cm'] as const;
      const ranges = [[32, 62], [66, 150], [52, 150], [70, 160], [28, 50], [22, 52], [38, 90], [24, 58]] as const;
      fields.forEach((field, index) => {
        const [min, max] = ranges[index];
        adjusted[field] = clamp(current[field] + next[field] - previous[field], min, max);
      });
      return adjusted;
    });
    setNotice(null);
  }

  function applyEstimate() {
    const estimate = estimateFromHeightWeight(draft.height_cm, draft.weight_kg, draft.body_type, draft.body_shape);
    setDraft((current) => ({ ...current, ...estimate }));
    setNotice(
      'Medidas estimadas a partir de altura, peso e tipo de corpo. Ajuste com fita métrica para maior precisão.'
    );
  }

  function changeBodyType(type: AvatarBodyType) {
    const estimate = estimateFromHeightWeight(draft.height_cm, draft.weight_kg, type, draft.body_shape);
    setDraft((current) => ({ ...current, body_type: type, ...estimate }));
    setNotice('Tipo de corpo alterado: as circunferências foram recalculadas.');
  }

  function changeBodyShape(shape: AvatarBodyShape) {
    setDraft((current) => ({
      ...current,
      body_shape: shape,
      ...estimateFromHeightWeight(current.height_cm, current.weight_kg, current.body_type, shape),
    }));
    setNotice('Silhueta atualizada. Você pode refinar cada medida abaixo.');
  }

  /** Garante que o perfil exista antes de enviar a foto facial. */
  async function ensureAvatarId(): Promise<string> {
    if (avatarId) return avatarId;
    const created = await api.post<AvatarProfile>('/users/me/avatars', {
      ...draft,
      is_default: true,
      base_model_id: 'parametric-v2',
    });
    setAvatarId(created.id);
    return created.id;
  }

  function setPortraitPreview(file: File, image: Blob = file, reuseExisting = false, converted = false) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = URL.createObjectURL(image);
    setFacePending({ file, reuseExisting, converted, previewUrl: previewUrl.current });
  }

  function pickFaceFile(file: File) {
    setNotice(null);
    setFaceError(null);
    if (file.size > 12 * 1024 * 1024) {
      setFaceError('Escolha uma foto de até 12 MB.');
      return;
    }
    setPortraitPreview(file);
  }

  function cancelFacePending() {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setFacePending(null);
    setFaceError(null);
  }

  async function previewSavedFace() {
    if (!avatarId) return;
    setFaceBusy(true);
    setFaceError(null);
    setNotice(null);
    try {
      const { blob } = await api.download(faceAssetPath(avatarId));
      setPortraitPreview(new File([blob], 'retrato', { type: blob.type }), blob, true);
    } catch {
      setFaceError('A foto salva está indisponível. Escolha uma nova foto para continuar.');
    } finally {
      setFaceBusy(false);
    }
  }

  async function convertPortraitPreview() {
    if (!facePending || faceBusy) return;
    if (facePending.converted) {
      setFaceError('A prévia da foto ficou indisponível. Escolha outro arquivo.');
      return;
    }
    setFaceBusy(true);
    setFaceError(null);
    try {
      const data = new FormData();
      data.append('file', facePending.file);
      const image = await api.uploadPreview('/users/me/face-preview', data);
      setPortraitPreview(facePending.file, image, facePending.reuseExisting, true);
    } catch {
      setFaceError('Não foi possível abrir esse retrato. Envie uma foto JPG, PNG, WebP ou HEIC válida.');
    } finally {
      setFaceBusy(false);
    }
  }

  async function confirmFace() {
    if (!facePending || faceBusy || saving || loading) return;
    setFaceBusy(true);
    setFaceError(null);
    setNotice(null);
    try {
      const id = await ensureAvatarId();
      const path = `/users/me/avatars/${id}/face`;
      let updated: AvatarProfile;
      if (facePending.reuseExisting) {
        updated = await api.post<AvatarProfile>(path);
      } else {
        const data = new FormData();
        data.append('file', facePending.file);
        updated = await api.upload<AvatarProfile>(path, data);
      }
      setAvatarId(id);
      setDraft((current) => ({
        ...current,
        skin_tone: updated.skin_tone,
        face_photo_url: updated.face_photo_url ?? null,
        face_texture_url: updated.face_texture_url ?? null,
        face_metrics: updated.face_metrics ?? null,
        appearance: updated.appearance ?? current.appearance,
      }));
      cancelFacePending();
      setAvatarView('face');
      setViewRevision((revision) => revision + 1);
      stageRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      setNotice(updated.face_metrics?.hair ? 'Rosto, tom de pele e cabelo incorporados ao avatar.' : 'Rosto e tom de pele incorporados. O cabelo ficou no modo manual.');
    } catch (err) {
      setFaceError(err instanceof Error ? err.message : 'Não foi possível adaptar o rosto. Tente outra foto.');
    } finally {
      setFaceBusy(false);
    }
  }

  /** Remove a foto facial e restaura o rosto padrão do manequim. */
  async function removeFace() {
    if (!avatarId) return;
    setFaceBusy(true);
    setFaceError(null);
    setNotice(null);
    try {
      const updated = await api.delete<AvatarProfile>(`/users/me/avatars/${avatarId}/face`);
      setDraft((current) => ({
        ...current,
        skin_tone: updated.skin_tone,
        face_photo_url: updated.face_photo_url ?? null,
        face_texture_url: updated.face_texture_url ?? null,
        face_metrics: updated.face_metrics ?? null,
        appearance: updated.appearance ?? current.appearance,
      }));
      setNotice('Foto removida. O rosto padrão foi restaurado.');
    } catch (err) {
      setFaceError(err instanceof Error ? err.message : 'Não foi possível remover a foto.');
    } finally {
      setFaceBusy(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      // face_* são gerenciados pelos endpoints dedicados de foto facial.
      const { face_photo_url, face_texture_url, face_metrics, ...measurements } = draft;
      void face_photo_url;
      void face_texture_url;
      void face_metrics;
      const payload = {
        ...measurements,
        is_default: true,
        base_model_id: 'parametric-v2',
      };
      if (avatarId) {
        const updated = await api.put<AvatarProfile>(`/users/me/avatars/${avatarId}`, payload);
        setAvatarId(updated.id);
      } else {
        const created = await api.post<AvatarProfile>('/users/me/avatars', payload);
        setAvatarId(created.id);
      }
      setNotice('Avatar salvo. Ele será usado no provador e nos looks.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o avatar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-primary/70">Avatar</p>
          <h1 className="mt-2 font-display text-3xl text-foreground">Seu corpo em medidas</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            O manequim é gerado a partir das medidas abaixo: altura, circunferências e
            comprimentos viram a geometria da cena. Arraste para girar e veja a silhueta mudar
            em tempo real.
          </p>
          <p className="mt-2 flex max-w-2xl items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Este é um manequim paramétrico: não há body scan nem fotogrametria — as medidas
              informadas viram a geometria. Quanto mais fiel a fita métrica, mais próxima a
              silhueta real; ela é uma aproximação, não uma reprodução do corpo.
            </span>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href="/app/tryon">
              <Shirt className="mr-2 h-4 w-4" />
              Ir ao provador
            </Link>
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            <Save className="mr-2 h-4 w-4" />
            {avatarId ? 'Salvar alterações' : 'Criar avatar'}
          </Button>
        </div>
      </header>

      {notice && (
        <p className="rounded-lg bg-primary/10 px-4 py-2 text-sm text-primary" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando seu avatar…
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,420px),minmax(0,1fr)]">
        <div className="order-2 min-w-0 space-y-4 xl:order-1">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Ruler className="h-4 w-4" /> Altura e peso
              </CardTitle>
              <CardDescription>
                Usados para estimar as circunferências e calcular o IMC de referência.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <MetricField
                id="height"
                label="Altura"
                value={draft.height_cm}
                min={140}
                max={210}
                unit="cm"
                onChange={(value) => updateHeight(value)}
              />
              <MetricField
                id="weight"
                label="Peso"
                value={draft.weight_kg}
                min={40}
                max={150}
                unit="kg"
                onChange={updateWeight}
              />
              <div className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                IMC calculado: <strong className="text-foreground">{rig.bmi.toFixed(1)}</strong> · o
                IMC é apenas uma referência populacional, não avalia saúde nem composição corporal.
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Tipo de corpo</CardTitle>
              <CardDescription>
                Define a distribuição inicial das medidas. Depois você ajusta cada número.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <fieldset className="space-y-2 border-b border-border pb-3">
                <legend className="text-sm font-medium">Silhueta</legend>
                <div className="flex flex-wrap gap-2">
                  {([['feminine', 'Feminina'], ['masculine', 'Masculina'], ['neutral', 'Neutra']] as const).map(([shape, label]) => (
                    <Button key={shape} type="button" size="sm" aria-pressed={draft.body_shape === shape}
                      variant={draft.body_shape === shape ? 'default' : 'outline'} onClick={() => changeBodyShape(shape)}>
                      {label}
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Trocar a silhueta recalcula as medidas estimadas.</p>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                {BODY_TYPES.map((type) => (
                  <button
                    key={type.value}
                    type="button"
                    onClick={() => changeBodyType(type.value)}
                    className={
                      draft.body_type === type.value
                        ? 'rounded-full border border-primary bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary'
                        : 'rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground'
                    }
                  >
                    {type.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {BODY_TYPES.find((type) => type.value === draft.body_type)?.hint}
              </p>
              <Button variant="outline" size="sm" onClick={applyEstimate}>
                <RotateCcw className="mr-2 h-4 w-4" />
                Recalcular medidas a partir de altura e peso
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Circunferências</CardTitle>
              <CardDescription>Medidas com fita métrica, sem apertar.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <MetricField
                id="shoulders"
                label="Ombros (largura)"
                value={draft.shoulders_cm}
                min={34}
                max={62}
                unit="cm"
                onChange={(value) => update('shoulders_cm', value)}
                help="De ponta a ponta dos ombros, por cima."
              />
              <MetricField
                id="chest"
                label="Tórax / busto"
                value={draft.chest_cm}
                min={70}
                max={150}
                unit="cm"
                onChange={(value) => update('chest_cm', value)}
                help="Na parte mais proeminente."
              />
              <MetricField
                id="waist"
                label="Cintura"
                value={draft.waist_cm}
                min={55}
                max={150}
                unit="cm"
                onChange={(value) => update('waist_cm', value)}
                help="Na parte mais estreita do tronco."
              />
              <MetricField
                id="hips"
                label="Quadril"
                value={draft.hips_cm}
                min={70}
                max={160}
                unit="cm"
                onChange={(value) => update('hips_cm', value)}
                help="Na parte mais larga do quadril."
              />
              <MetricField
                id="neck"
                label="Pescoço"
                value={draft.neck_cm}
                min={28}
                max={50}
                unit="cm"
                onChange={(value) => update('neck_cm', value)}
              />
              <MetricField
                id="bicep"
                label="Bíceps"
                value={draft.bicep_cm}
                min={22}
                max={52}
                unit="cm"
                onChange={(value) => update('bicep_cm', value)}
              />
              <MetricField
                id="thigh"
                label="Coxa"
                value={draft.thigh_cm}
                min={38}
                max={90}
                unit="cm"
                onChange={(value) => update('thigh_cm', value)}
              />
              <MetricField
                id="calf"
                label="Panturrilha"
                value={draft.calf_cm}
                min={24}
                max={60}
                unit="cm"
                onChange={(value) => update('calf_cm', value)}
                help="Parte mais larga da panturrilha, com a perna firme."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Comprimentos</CardTitle>
              <CardDescription>
                Influenciam a proporção entre tronco, braços e pernas.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <MetricField
                id="arm"
                label="Braço (ombro ao punho)"
                value={draft.arm_length_cm}
                min={44}
                max={82}
                unit="cm"
                onChange={(value) => update('arm_length_cm', value)}
              />
              <MetricField
                id="leg"
                label="Perna (entrepernas)"
                value={draft.leg_length_cm}
                min={55}
                max={105}
                unit="cm"
                onChange={updateLegLength}
                help="Do entrepernas até o chão, sem sapato."
              />
              <MetricField
                id="leg-proportion"
                label="Proporção das pernas"
                value={draft.leg_proportion}
                min={42}
                max={58}
                step={0.5}
                unit="% da altura"
                onChange={updateLegProportion}
                help="Maior = pernas mais longas e tronco menor; a altura total não muda. Mexe nos dois campos acima."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Tom de pele</CardTitle>
              <CardDescription>Ajuste a cor no avatar e salve quando estiver como você quer.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {SKIN_TONES.map((tone) => (
                  <button
                    key={tone.value}
                    type="button"
                    onClick={() => update('skin_tone', tone.value)}
                    aria-label={tone.label}
                    title={tone.label}
                    className={
                      draft.skin_tone === tone.value
                        ? 'h-9 w-9 rounded-full ring-2 ring-ring ring-offset-2'
                        : 'h-9 w-9 rounded-full'
                    }
                    style={{ backgroundColor: tone.value }}
                  />
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="color" aria-label="Personalizar tom de pele" value={draft.skin_tone}
                    className="h-8 w-10 cursor-pointer rounded-md border border-input bg-background p-0.5"
                    onChange={(event) => update('skin_tone', event.target.value.toUpperCase())} />
                  Tom atual
                </label>
                {draft.face_metrics?.skin_tone && draft.skin_tone !== draft.face_metrics.skin_tone && (
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => update('skin_tone', draft.face_metrics?.skin_tone ?? draft.skin_tone)}>
                    Voltar ao tom da foto
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card id="rosto" className="scroll-mt-32">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Smile className="h-4 w-4" /> Personalizar rosto
              </CardTitle>
              <CardDescription>
                Enquadre todo o cabelo, inclusive o topo e as pontas, em uma foto de frente com luz uniforme. O avatar usa a foto para ajustar o rosto, o tom de pele e o cabelo.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr,auto,auto]">
                <label className="space-y-1 text-sm">
                  <span className="block">Cabelo</span>
                  <select className="select-field" value={draft.appearance.hair} onChange={(event) => {
                    update('appearance', { ...draft.appearance, hair: event.target.value as AvatarAppearance['hair'] });
                    setAvatarView('face');
                    setViewRevision((revision) => revision + 1);
                  }}>
                    {draft.face_metrics?.hair && <option value="photo">Da foto</option>}
                    <option value="short">Curto</option>
                    <option value="swept">Penteado de lado</option>
                    <option value="tied">Preso</option>
                    <option value="none">Sem cabelo</option>
                  </select>
                </label>
                <label className="space-y-1 text-sm">
                  <span className="block">{draft.appearance.hair === 'photo' ? 'Cor da foto' : 'Cor do cabelo'}</span>
                  <input type="color" disabled={draft.appearance.hair === 'photo'} value={draft.appearance.hair === 'photo' && draft.face_metrics?.hair?.kind === 'measured' ? draft.face_metrics.hair.color : draft.appearance.hair_color}
                    className="h-9 w-11 cursor-pointer rounded-md border border-input bg-background p-0.5"
                    onChange={(event) => update('appearance', { ...draft.appearance, hair_color: event.target.value })} />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="block">Cor dos olhos</span>
                  <input type="color" value={draft.appearance.eye_color}
                    className="h-9 w-11 cursor-pointer rounded-md border border-input bg-background p-0.5"
                    onChange={(event) => update('appearance', { ...draft.appearance, eye_color: event.target.value })} />
                </label>
              </div>
              {faceError && <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{faceError}</p>}
              <input ref={galleryInput} type="file" accept="image/*,.heic,.heif" className="sr-only" tabIndex={-1}
                aria-label="Arquivo do retrato" onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) pickFaceFile(file);
                }} />
              {cameraOpen ? (
                <PhotoCamera onCancel={() => setCameraOpen(false)} onChooseFile={() => {
                  setCameraOpen(false);
                  galleryInput.current?.click();
                }} onPhoto={(file) => {
                  setCameraOpen(false);
                  pickFaceFile(file);
                }} />
              ) : facePending ? (
                <div className="space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img key={facePending.previewUrl} src={facePending.previewUrl} alt="Prévia do retrato"
                    className="mx-auto max-h-60 w-full rounded-lg bg-muted object-contain"
                    onError={() => void convertPortraitPreview()} />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" disabled={faceBusy || saving || loading}
                      onClick={() => void confirmFace()}>
                      {faceBusy ? 'Processando retrato…' : 'Adaptar rosto e tom de pele'}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" disabled={faceBusy}
                      onClick={cancelFacePending}>Cancelar</Button>
                  </div>
                </div>
              ) : (
                <>
                  {draft.face_photo_url && (
                    <p className="rounded-lg bg-muted p-3 text-sm" role="status">
                      {draft.face_metrics?.model_version === 4
                        ? 'Rosto personalizado pela foto.'
                        : 'Use a foto salva para adaptar o rosto do avatar.'}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={faceBusy || saving || loading}
                      onClick={() => { setFaceError(null); setCameraOpen(true); }}>Tirar foto</Button>
                    <Button type="button" size="sm" variant="outline" disabled={faceBusy || saving || loading}
                      onClick={() => galleryInput.current?.click()}>Escolher na galeria</Button>
                    {draft.face_photo_url && (
                      <>
                        <Button type="button" size="sm" variant="outline" disabled={faceBusy || saving || loading}
                          onClick={() => void previewSavedFace()}>Usar foto salva</Button>
                        <Button type="button" size="sm" variant="ghost" className="text-destructive"
                          disabled={faceBusy || saving || loading} onClick={() => void removeFace()}>Remover foto</Button>
                      </>
                    )}
                  </div>
                  {faceBusy && <p role="status" className="text-xs text-muted-foreground">Preparando fotografia…</p>}
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="order-1 min-w-0 space-y-3 xl:order-2">
          <div ref={stageRef} className="stage-surface relative h-[62vh] min-h-[460px] overflow-hidden rounded-2xl border border-border/80 shadow-[var(--shadow-float)] xl:sticky xl:top-24 xl:h-[calc(100vh-8rem)]">
            <AvatarCanvas rig={rig} className="h-full w-full" view={avatarView} viewRevision={viewRevision} />
            <div className="pointer-events-none absolute left-4 top-4 rounded-full bg-white/85 px-3 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur">
              Pose A
            </div>
            <div className="pointer-events-none absolute top-4 right-4 hidden sm:block rounded-lg bg-white/80 px-3 py-2 text-xs text-muted-foreground shadow-sm backdrop-blur sm:right-auto">
              {draft.height_cm} cm · ombros {draft.shoulders_cm} · tórax {draft.chest_cm} · cintura{' '}
              {draft.waist_cm} · quadril {draft.hips_cm}
            </div>
          </div>
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Este avatar é gerado por medidas antropométricas e geometria procedural. Não é um
              escaneamento 3D nem uma foto do seu corpo, e não simula caimento de tecido — ele
              serve para comparar proporções, comprimentos e paleta com o look montado.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
