'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  ImageUp,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shirt,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';

import {
  MultiAngleCapture,
  getCategoryAngleConfigs,
  type PhotoSlot,
} from '@/components/wardrobe/multi-angle-capture';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, loadWardrobe, mediaUrl } from '@/lib/api';
import { SLEEVE_OPTIONS } from '@/components/avatar/sleeve-fit';
import { getSession } from '@/lib/auth';
import {
  COMMON_COLORS,
  CONDITIONS,
  GARMENT_CATEGORIES,
  SEASONS,
  categoryLabel,
  colorHex,
  conditionLabel,
  seasonLabel,
  type Garment,
  type GarmentCategory,
  type GarmentMeasurements,
} from '@/lib/types';

interface FormState {
  name: string;
  category: GarmentCategory;
  primary_color: string;
  secondary_colors: string;
  subcategory: string;
  custom_category: string;
  pattern: string;
  cut: string;
  brand: string;
  material: string;
  season: string;
  style: string;
  formality: number;
  condition: string;
  occasions: string;
  notes: string;
  measurements: GarmentMeasurements | null;
}

const EMPTY_FORM: FormState = {
  name: '',
  category: 'tops',
  primary_color: '',
  secondary_colors: '',
  subcategory: '',
  custom_category: '',
  pattern: '',
  cut: '',
  brand: '',
  material: '',
  season: 'all_season',
  style: '',
  formality: 5,
  condition: 'good',
  occasions: '',
  notes: '',
  measurements: null,
};

type MeasurementField = {
  [Key in keyof GarmentMeasurements]-?: NonNullable<GarmentMeasurements[Key]> extends number ? Key : never;
}[keyof GarmentMeasurements];
type Measurement = [MeasurementField, string, number];
const UPPER_MEASURES: Measurement[] = [
  ['garment_length_cm', 'Comprimento da peça', 150],
  ['sleeve_length_cm', 'Comprimento da manga', 100],
  ['chest_width_cm', 'Largura do tórax (peça plana)', 200],
];
const CATEGORY_MEASURES: Partial<Record<GarmentCategory, Measurement[]>> = {
  tops: UPPER_MEASURES,
  outerwear: UPPER_MEASURES,
  dresses: [UPPER_MEASURES[0], UPPER_MEASURES[1], ['bust_cm', 'Circunferência do busto', 200]],
  bottoms: [['waistband_cm', 'Circunferência do cós', 150], ['inseam_cm', 'Entreperna', 120], ['outseam_cm', 'Comprimento lateral', 130]],
  footwear: [['foot_length_cm', 'Comprimento interno', 40], ['foot_width_cm', 'Largura interna', 15]],
};

/** O que a análise local mediu na foto antes do cadastro (tarefa: conferir). */
interface PhotoAnalysis {
  sleeve_style?: GarmentMeasurements['photo_sleeve_style'];
  width: number;
  height: number;
  aspect_ratio: number | null;
  dominant_color: { name: string; hex: string; share: number } | null;
  background_removed: boolean;
  suggestions?: Partial<{ category: GarmentCategory; subcategory: string; primary_color: string;
    secondary_colors: string[]; pattern: string; material: string; cut: string }>;
}

export default function WardrobePage() {
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [filters, setFilters] = useState({ primary_color: '', style: '', occasion: '', custom_category: '', subcategory: '' });
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [visionEnabled, setVisionEnabled] = useState(false);
  const [underused, setUnderused] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [wearingId, setWearingId] = useState<string | null>(null);
  const [usingVision, setUsingVision] = useState(false);
  const selectedFile = useRef<File | undefined>(undefined);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [angleSlots, setAngleSlots] = useState<Record<string, PhotoSlot>>({});
  const [additionalPhotos, setAdditionalPhotos] = useState<PhotoSlot[]>([]);
  const [photoAnalysis, setPhotoAnalysis] = useState<PhotoAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [cardUploading, setCardUploading] = useState<string | null>(null);
  const [reprocessing, setReprocessing] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const cardPhotoInput = useRef<HTMLInputElement>(null);
  const cardPhotoTarget = useRef<string | null>(null);

  useEffect(() => {
    setFavoritesOnly(new URLSearchParams(window.location.search).get('favorites') === '1');
    let active = true;
    api.get<{ photo_analysis: boolean }>('/capabilities')
      .then(({ photo_analysis }) => { if (active) setVisionEnabled(photo_analysis); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // Análise da foto frontal ANTES do cadastro: mede paleta e dimensões
  const frontFile = angleSlots.front?.file;
  useEffect(() => {
    selectedFile.current = frontFile;
    setPhotoAnalysis(null);
    setAnalysisError(null);
    if (!frontFile) {
      setAnalyzing(false);
      return undefined;
    }
    let cancelled = false;
    setAnalyzing(true);
    const data = new FormData();
    data.append('file', frontFile);
    api
      .upload<PhotoAnalysis>('/garments/analyze-photo', data)
      .then((result) => {
        if (!cancelled) setPhotoAnalysis(result);
      })
      .catch((err) => {
        if (!cancelled) setAnalysisError(err instanceof Error ? err.message : 'Falha ao analisar a foto.');
      })
      .finally(() => {
        if (!cancelled) setAnalyzing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [frontFile]);

  async function analyzeWithAI() {
    if (!frontFile) return;
    setAnalysisError(null);
    setUsingVision(true);
    try {
      const data = new FormData();
      data.append('file', frontFile);
      data.append('use_ai', 'true');
      const result = await api.upload<PhotoAnalysis>('/garments/analyze-photo', data);
      if (selectedFile.current === frontFile) setPhotoAnalysis(result);
    } catch (err) {
      if (selectedFile.current === frontFile) setAnalysisError(err instanceof Error ? err.message : 'Falha na análise por IA.');
    } finally {
      setUsingVision(false);
    }
  }

  function openEditor(garment?: Garment) {
    setEditingId(garment?.id ?? null);
    setAngleSlots({});
    setAdditionalPhotos([]);
    setForm(garment ? {
      name: garment.name,
      category: garment.category,
      primary_color: garment.primary_color ?? '',
      secondary_colors: garment.secondary_colors.join(', '),
      subcategory: garment.subcategory ?? '',
      custom_category: garment.custom_category ?? '',
      pattern: garment.pattern ?? '',
      cut: garment.cut ?? '',
      brand: garment.brand ?? '',
      material: garment.material ?? '',
      season: garment.season ?? '',
      style: garment.style ?? '',
      formality: garment.formality,
      condition: garment.condition,
      occasions: garment.occasions.join(', '),
      notes: garment.notes ?? '',
      measurements: garment.measurements ?? null,
    } : EMPTY_FORM);
    setDetailId(null);
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function recordWear(garment: Garment) {
    setWearingId(garment.id);
    try {
      const updated = await api.post<Garment>('/garments/' + garment.id + '/wear');
      setGarments((items) => items.map((item) => item.id === updated.id ? updated : item));
      setNotice('Uso registrado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao registrar o uso.');
    } finally {
      setWearingId(null);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setGarments(await loadWardrobe());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar as peças.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = getSession().accessToken;
    if (!token) return;
    api.setToken(token);
    void load();
  }, [load]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!form.name.trim()) {
      setError('Dê um nome para a peça.');
      return;
    }

    setSaving(true);
    try {
      const metadata = {
        name: form.name.trim(),
        category: form.category,
        primary_color: form.primary_color.trim().toLowerCase() || null,
        secondary_colors: form.secondary_colors.split(',').map((color) => color.trim()).filter(Boolean),
        subcategory: form.subcategory.trim() || null,
        custom_category: form.custom_category.trim() || null,
        pattern: form.pattern.trim() || null,
        cut: form.cut.trim() || null,
        brand: form.brand.trim() || null,
        material: form.material.trim() || null,
        season: form.season || null,
        style: form.style.trim() || null,
        formality: form.formality,
        condition: form.condition,
        occasions: form.occasions
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
        notes: form.notes.trim() || null,
        measurements: form.measurements,
      };
      const slots = [...Object.values(angleSlots), ...additionalPhotos].filter((slot) => slot.file);
      if (slots.length > 12) {
        setError('Selecione até 12 fotos por cadastro.');
        return;
      }

      if (editingId) {
        await api.put('/garments/' + editingId, metadata);
        setNotice('Informações da peça atualizadas.');
      } else if (slots.length > 0) {
        const data = new FormData();
        data.append('metadata', JSON.stringify(metadata));
        for (const slot of slots) {
          if (!slot.file) continue;
          data.append('angles', slot.angle);
          data.append('photos', slot.file);
        }
        setUploadProgress(0);
        const created = await api.upload<Garment>('/garments/with-photos', data, setUploadProgress);
        setNotice(created.asset_status === 'failed'
          ? 'Peça e fotos salvas. Você pode reprocessar a textura nos detalhes.'
          : 'Peça e fotos salvas no seu guarda-roupa.');
      } else {
        await api.post<Garment>('/garments', metadata);
        setNotice('Peça cadastrada. Você pode adicionar fotos nos detalhes.');
      }

      setEditingId(null);
      setForm(EMPTY_FORM);
      setAngleSlots({});
      setAdditionalPhotos([]);
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a peça.');
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  }

  async function uploadPhoto(garmentId: string, file: File) {
    const data = new FormData();
    data.append('file', file);
    data.append('angle', 'front');
    data.append('is_primary', 'true');
    await api.upload(`/garments/${garmentId}/images`, data);
  }

  function pickCardPhoto(garmentId: string) {
    cardPhotoTarget.current = garmentId;
    cardPhotoInput.current?.click();
  }

  async function onCardPhotoPicked(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    const garmentId = cardPhotoTarget.current;
    cardPhotoTarget.current = null;
    if (!file || !garmentId) return;

    setCardUploading(garmentId);
    setError(null);
    setNotice(null);
    try {
      await uploadPhoto(garmentId, file);
      setNotice('Foto da peça atualizada.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a foto.');
    } finally {
      setCardUploading(null);
    }
  }

  /** Regenera o ativo visual a partir das fotos já enviadas (recuperação). */
  async function reprocess(garment: Garment) {
    setReprocessing(garment.id);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<{ asset_status: string; asset?: Garment['asset'] }>(
        `/garments/${garment.id}/reprocess`
      );
      setNotice(
        ['completed', 'limited'].includes(result.asset_status)
          ? result.asset?.provider === 'local-fabric'
            ? 'Material e modelagem do provador atualizados.'
            : 'A foto foi preservada. Para extrair o tecido, fotografe a peça inteira em um fundo liso e contrastante.'
          : 'Não foi possível processar a foto. A imagem original continua salva.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao reprocessar a foto.');
    } finally {
      setReprocessing(null);
    }
  }

  async function toggleFavorite(garment: Garment) {
    try {
      const updated = await api.put<Garment>(`/garments/${garment.id}`, {
        is_favorite: !garment.is_favorite,
      });
      setGarments((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao atualizar a peça.');
    }
  }

  async function remove(garment: Garment) {
    if (!window.confirm(`Remover "${garment.name}" do guarda-roupa?`)) return;
    try {
      await api.delete(`/garments/${garment.id}`);
      setGarments((prev) => prev.filter((item) => item.id !== garment.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao remover a peça.');
    }
  }

  const detailGarment = useMemo(
    () => garments.find((item) => item.id === detailId) ?? null,
    [garments, detailId]
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = garments.filter((garment) => {
      const matchesCategory = !categoryFilter || garment.category === categoryFilter;
      const matchesTerm =
        !term ||
        garment.name.toLowerCase().includes(term) ||
        (garment.brand ?? '').toLowerCase().includes(term) ||
        (garment.material ?? '').toLowerCase().includes(term) ||
        (garment.subcategory ?? '').toLowerCase().includes(term);
      const matchesFilters = Object.entries(filters).every(([key, value]) => !value ||
        (key === 'occasion' ? garment.occasions.includes(value) :
          key === 'primary_color' ? [garment.primary_color, ...garment.secondary_colors].includes(value) :
          garment[key as 'style' | 'custom_category' | 'subcategory'] === value));
      return (!favoritesOnly || garment.is_favorite) && matchesCategory && matchesTerm && matchesFilters;
    });
    return underused ? matches.sort((a, b) =>
      a.wear_count - b.wear_count || (a.last_worn_at ?? '').localeCompare(b.last_worn_at ?? '')) : matches;
  }, [garments, search, categoryFilter, filters, underused, favoritesOnly]);

  const filterOptions = useMemo(() => ({
    primary_color: [...new Set(garments.flatMap((g) => [g.primary_color ?? '', ...g.secondary_colors]))],
    style: [...new Set(garments.map((g) => g.style ?? ''))],
    occasion: [...new Set(garments.flatMap((g) => g.occasions))],
    custom_category: [...new Set(garments.map((g) => g.custom_category ?? ''))],
    subcategory: [...new Set(garments.map((g) => g.subcategory ?? ''))],
  }), [garments]);

  return (
    <div className="space-y-6">
      <input
        ref={cardPhotoInput}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={onCardPhotoPicked}
        aria-label="Enviar foto da peça"
      />

      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-primary/70">Guarda-roupa</p>
          <h1 className="mt-2 font-display text-3xl text-foreground">Minhas peças</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {loading ? 'Carregando…' : `${garments.length} peças no acervo`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Atualizar
          </Button>
          <Button onClick={() => openEditor()} disabled={saving}>
            <Plus className="mr-2 h-4 w-4" />
            Nova peça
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

      {formOpen && (
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? 'Editar peça' : 'Cadastrar peça'}</CardTitle>
            <CardDescription>
              Cadastre a peça com nome, categoria e, se quiser, uma foto. Tudo fica salvo no
              seu guarda-roupa.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit}>
              <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Input
                label="Nome *"
                required
                placeholder="Camiseta de algodão"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />

              <div>
                <label htmlFor="category" className="mb-1.5 block text-sm font-medium">
                  Categoria *
                </label>
                <select
                  id="category"
                  className="select-field"
                  value={form.category}
                  onChange={(event) =>
                    setForm({ ...form, category: event.target.value as GarmentCategory })
                  }
                >
                  {GARMENT_CATEGORIES.map((category) => (
                    <option key={category.value} value={category.value}>
                      {category.label}
                    </option>
                  ))}
                </select>
              </div>

              {['tops', 'outerwear', 'dresses'].includes(form.category) && (
                <div>
                  <label htmlFor="sleeve-style" className="mb-1.5 block text-sm font-medium">Tipo de manga</label>
                  <select id="sleeve-style" className="select-field" value={form.measurements?.sleeve_style ?? ''}
                    onChange={(event) => setForm({
                      ...form, measurements: { ...form.measurements, sleeve_style: (event.target.value || null) as GarmentMeasurements['sleeve_style'] },
                    })}>
                    <option value="">Automática</option>
                    {SLEEVE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  {(() => {
                    const estimate = photoAnalysis?.sleeve_style ?? form.measurements?.photo_sleeve_style;
                    const label = SLEEVE_OPTIONS.find((option) => option.value === estimate)?.label;
                    return label && !form.measurements?.sleeve_style
                      ? <p className="mt-1 text-xs text-muted-foreground">Detectada na foto · {label}</p>
                      : null;
                  })()}
                </div>
              )}

              <Input label="Cor principal" list="garment-colors" maxLength={50} value={form.primary_color}
                onChange={(event) => setForm({ ...form, primary_color: event.target.value })} />
              <datalist id="garment-colors">
                {COMMON_COLORS.map((color) => <option key={color.value} value={color.value}>{color.label}</option>)}
              </datalist>
              {([
                ['subcategory', 'Subcategoria', 'Ex.: camisa, saia ou bermuda'],
                ['custom_category', 'Categoria personalizada', 'Ex.: alfaiataria'],
                ['pattern', 'Estampa', 'Ex.: listras finas'],
                ['cut', 'Modelagem', 'Ex.: reta ou oversized'],
                ['secondary_colors', 'Cores secundárias', 'Separadas por vírgula'],
              ] as const).map(([field, label, placeholder]) => (
                <Input key={field} label={label} placeholder={placeholder}
                  maxLength={field === 'secondary_colors' ? 250 : field === 'pattern' ? 100 : 50}
                  value={form[field]} onChange={(event) => setForm({ ...form, [field]: event.target.value })} />
              ))}

              <Input
                label="Marca"
                placeholder="Ex.: Osklen"
                value={form.brand}
                onChange={(event) => setForm({ ...form, brand: event.target.value })}
              />

              <Input
                label="Tecido / material"
                placeholder="Ex.: linho"
                value={form.material}
                onChange={(event) => setForm({ ...form, material: event.target.value })}
              />

              <div>
                <label htmlFor="season" className="mb-1.5 block text-sm font-medium">
                  Estação
                </label>
                <select
                  id="season"
                  className="select-field"
                  value={form.season}
                  onChange={(event) => setForm({ ...form, season: event.target.value })}
                >
                  {SEASONS.map((season) => (
                    <option key={season.value} value={season.value}>
                      {season.label}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                label="Estilo"
                placeholder="Ex.: minimalista"
                value={form.style}
                onChange={(event) => setForm({ ...form, style: event.target.value })}
              />

              <Input
                label="Ocasiões (separadas por vírgula)"
                placeholder="trabalho, casual"
                value={form.occasions}
                onChange={(event) => setForm({ ...form, occasions: event.target.value })}
              />

              <div>
                <label htmlFor="condition" className="mb-1.5 block text-sm font-medium">
                  Estado
                </label>
                <select
                  id="condition"
                  className="select-field"
                  value={form.condition}
                  onChange={(event) => setForm({ ...form, condition: event.target.value })}
                >
                  {CONDITIONS.map((condition) => (
                    <option key={condition.value} value={condition.value}>
                      {condition.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label htmlFor="formality" className="mb-1.5 block text-sm font-medium">
                  Formalidade: {form.formality}/10
                </label>
                <input
                  id="formality"
                  type="range"
                  min={1}
                  max={10}
                  value={form.formality}
                  onChange={(event) => setForm({ ...form, formality: Number(event.target.value) })}
                  className="w-full accent-[hsl(var(--primary))]"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  1 = praia e academia · 10 = black tie
                </p>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                {!editingId && <MultiAngleCapture
                  category={form.category}
                  slots={angleSlots}
                  onChange={setAngleSlots}
                  additionalPhotos={additionalPhotos}
                  onAdditionalChange={setAdditionalPhotos}
                />}

                {frontFile && visionEnabled && (
                  <Button type="button" className="mt-3" variant="outline" size="sm"
                    onClick={() => void analyzeWithAI()} disabled={analyzing || usingVision}>
                    {usingVision ? 'Analisando com IA…' : 'Enviar prévia à OpenAI para análise'}
                  </Button>
                )}
                {analyzing && <p role="status" className="mt-2 text-xs text-muted-foreground">Analisando foto…</p>}
                {analysisError && <p role="alert" className="mt-2 text-xs text-destructive">{analysisError}</p>}
                {frontFile && photoAnalysis && (
                  <div
                    className="mt-3 max-w-md rounded-xl border border-border bg-muted/50 p-3"
                    role="status"
                  >
                    <p className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <Info className="h-3.5 w-3.5 text-primary" />
                      Análise visual da vista frontal
                    </p>

                    <div className="mt-2 space-y-2 text-xs text-muted-foreground">
                      {photoAnalysis.suggestions && (
                        <div className="space-y-2">
                          <p>Confira as sugestões. O tecido é uma estimativa visual.</p>
                          <ul className="space-y-1">
                            {photoAnalysis.suggestions.category && <li>{categoryLabel(photoAnalysis.suggestions.category)}</li>}
                            {[photoAnalysis.suggestions.subcategory, photoAnalysis.suggestions.primary_color,
                              photoAnalysis.suggestions.secondary_colors?.join(', '), photoAnalysis.suggestions.pattern,
                              photoAnalysis.suggestions.material, photoAnalysis.suggestions.cut].filter(Boolean).map((value, index) =>
                              <li key={index}>{value}</li>)}
                          </ul>
                          <Button type="button" size="sm" variant="outline" onClick={() => {
                            const suggestion = photoAnalysis.suggestions;
                            if (!suggestion) return;
                            setForm((current) => ({
                              ...current, category: suggestion.category ?? current.category,
                              subcategory: suggestion.subcategory ?? current.subcategory,
                              primary_color: suggestion.primary_color ?? current.primary_color,
                              secondary_colors: suggestion.secondary_colors?.length ? suggestion.secondary_colors.join(', ') : current.secondary_colors,
                              pattern: suggestion.pattern ?? current.pattern, material: suggestion.material ?? current.material,
                              cut: suggestion.cut ?? current.cut,
                            }));
                          }}>Preencher sugestões</Button>
                        </div>
                      )}
                      <ul className="space-y-1">
                        <li>
                          Cor predominante:{' '}
                          <span className="font-medium text-foreground">
                            {photoAnalysis.dominant_color?.name ?? '—'}
                          </span>{' '}
                          {photoAnalysis.dominant_color && (
                            <span
                              className="inline-block h-2.5 w-2.5 translate-y-0.5 rounded-full ring-1 ring-black/15"
                              style={{ backgroundColor: photoAnalysis.dominant_color.hex }}
                              aria-hidden="true"
                            />
                          )}
                          {photoAnalysis.dominant_color
                            ? ` (${photoAnalysis.dominant_color.hex} · ${Math.round(
                                photoAnalysis.dominant_color.share * 100
                              )}% da peça)`
                            : ''}
                        </li>
                        <li>
                          Dimensões: {photoAnalysis.width}×{photoAnalysis.height} px
                        </li>
                      </ul>

                      {photoAnalysis.dominant_color && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setForm({
                              ...form,
                              primary_color:
                                photoAnalysis.dominant_color?.name ?? form.primary_color,
                            })
                          }
                        >
                          Usar a cor detectada
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label htmlFor="notes" className="mb-1.5 block text-sm font-medium">
                  Observações
                </label>
                <textarea
                  id="notes"
                  rows={3}
                  className="text-field"
                  placeholder="Combina melhor com calça de alfaiataria cinza…"
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                />
              </div>

              {CATEGORY_MEASURES[form.category] && (
                <details className="rounded-xl border border-border p-3 sm:col-span-2 lg:col-span-3">
                  <summary className="cursor-pointer text-sm font-medium">Medidas da peça para o provador</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    {CATEGORY_MEASURES[form.category]?.map(([field, label, max]) => (
                      <Input key={field} label={label + ' (cm)'} type="number" min={0.1} max={max} step="0.1"
                        value={form.measurements?.[field] ?? ''}
                        onChange={(event) => setForm({
                          ...form, measurements: { ...form.measurements, [field]: event.target.value ? Number(event.target.value) : null },
                        })} />
                    ))}
                  </div>
                </details>
              )}

              <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
                <Button type="submit" loading={saving}>
                  {uploadProgress === null ? 'Salvar peça' : uploadProgress < 100 ? `Enviando ${uploadProgress}%` : 'Processando fotos…'}
                </Button>
                <Button type="button" variant="ghost" disabled={saving} onClick={() => setFormOpen(false)}>
                  Cancelar
                </Button>
              </div>
              </fieldset>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Buscar por nome, marca ou tecido"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          className="select-field sm:w-56"
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value)}
        >
          <option value="">Todas as categorias</option>
          {GARMENT_CATEGORIES.map((category) => (
            <option key={category.value} value={category.value}>
              {category.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {([
          ['primary_color', 'Cor'], ['style', 'Estilo'], ['occasion', 'Ocasião'],
          ['subcategory', 'Subcategoria'], ['custom_category', 'Categoria personalizada'],
        ] as const).map(([key, label]) => (
          <select key={key} aria-label={label} className="select-field w-auto max-w-full"
            value={filters[key]} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })}>
            <option value="">{label}</option>
            {filterOptions[key].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR')).map((value) =>
              <option key={value} value={value}>{value}</option>)}
          </select>
        ))}
        <Button variant={favoritesOnly ? 'default' : 'outline'} aria-pressed={favoritesOnly}
          onClick={() => setFavoritesOnly((value) => !value)}>Favoritas</Button>
        <Button variant={underused ? 'default' : 'outline'} aria-pressed={underused}
          onClick={() => setUnderused((value) => !value)}>Menos usadas primeiro</Button>
      </div>
      {!loading && visible.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary">
              <Shirt className="h-6 w-6" />
            </span>
            <p className="max-w-sm text-sm text-muted-foreground">
              {garments.length === 0
                ? 'Seu guarda-roupa está vazio. Cadastre a primeira peça — com nome, categoria e uma foto — para que a Estilista IA possa montar combinações.'
                : 'Nenhuma peça corresponde ao filtro atual.'}
            </p>
            {garments.length === 0 && (
              <Button onClick={() => setFormOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Cadastrar primeira peça
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map((garment) => {
          const image =
            garment.images?.find((item) => item.is_primary) ?? garment.images?.[0] ?? null;
          const thumbnail = mediaUrl(image?.thumbnail_url ?? image?.url ?? null);
          const hex = colorHex(garment.primary_color);
          const uploading = cardUploading === garment.id;
          const busyReprocess = reprocessing === garment.id;

          // Origem do visual no provador: textura completa, textura parcial
          // (faltam ângulos), falha recuperável, foto salva sem textura ou só
          // cor cadastrada. O estado da cobertura (garment.asset_status) manda
          // porque é ele que distingue "atlas completo" de "atlas parcial".
          const coverage = garment.asset_status;
          const assetStatus = garment.asset?.status ?? coverage;
          const needsProcess = Boolean(image) && (assetStatus !== 'completed' || garment.asset?.provider === 'local');
          const badge = !image
            ? null
            : assetStatus === 'failed' || coverage === 'failed'
              ? {
                  label: 'Falha ao processar — foto preservada',
                  className: 'bg-amber-50/95 text-amber-800',
                  icon: <TriangleAlert className="h-3 w-3" aria-hidden="true" />,
                }
              : garment.asset?.provider !== 'local-fabric'
                ? {
                    label: needsProcess ? 'Foto salva · atualizar no provador' : 'Foto salva · cor e modelo de referência',
                    className: 'bg-white/85 text-foreground',
                    icon: null,
                  }
              : coverage === 'completed'
                ? {
                    label: 'Material pronto para o provador',
                    className: 'bg-white/85 text-foreground',
                    icon: null,
                  }
                : coverage === 'limited'
                  ? {
                      label: 'Textura parcial — envie os ângulos que faltam',
                      className: 'bg-amber-50/95 text-amber-800',
                      icon: <TriangleAlert className="h-3 w-3" aria-hidden="true" />,
                    }
                  : {
                      label: 'Foto salva · ainda sem textura',
                      className: 'bg-white/85 text-muted-foreground',
                      icon: null,
                    };

          return (
            <Card
              key={garment.id}
              className="group flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg"
            >
              <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                {thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbnail}
                    alt={`Foto de ${garment.name}`}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div
                    className="flex h-full flex-col items-center justify-center gap-2"
                    style={{ background: `linear-gradient(135deg, ${hex}22, ${hex}55)` }}
                  >
                    <span
                      className="h-14 w-14 rounded-full border-4 border-white/70 shadow-sm"
                      style={{ backgroundColor: hex }}
                      aria-hidden="true"
                    />
                    <span className="text-[10px] uppercase tracking-[0.22em] text-foreground/45">
                      Sem foto
                    </span>
                  </div>
                )}

                {badge && (
                  <span
                    className={`absolute bottom-2 left-2 flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-medium shadow-sm backdrop-blur ${badge.className}`}
                  >
                    {badge.icon}
                    {badge.label}
                  </span>
                )}

                <div className="absolute right-2 top-2 flex gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(garment)}
                    aria-label={
                      garment.is_favorite ? 'Remover dos favoritos' : 'Marcar como favorita'
                    }
                    className="grid h-8 w-8 place-items-center rounded-full bg-white/85 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:text-primary"
                  >
                    <Star
                      className={
                        garment.is_favorite ? 'h-4 w-4 fill-primary text-primary' : 'h-4 w-4'
                      }
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => pickCardPhoto(garment.id)}
                    aria-label={image ? 'Trocar foto da peça' : 'Adicionar foto da peça'}
                    className="grid h-8 w-8 place-items-center rounded-full bg-white/85 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:text-primary"
                  >
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <CardHeader className="pb-2 pt-4">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: hex }}
                    aria-hidden="true"
                  />
                  <CardTitle className="truncate text-base">{garment.name}</CardTitle>
                </div>
                <CardDescription className="truncate">
                  {categoryLabel(garment.category)}
                  {garment.brand ? ` · ${garment.brand}` : ''}
                </CardDescription>
              </CardHeader>

              <CardContent className="flex-1 space-y-3 text-sm">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Material</dt>
                    <dd className="truncate text-foreground">{garment.material || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Estação</dt>
                    <dd className="text-foreground">{seasonLabel(garment.season)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Estado</dt>
                    <dd className="text-foreground">{conditionLabel(garment.condition)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Formalidade</dt>
                    <dd className="text-foreground">{garment.formality}/10</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Usos</dt>
                    <dd className="text-foreground">{garment.wear_count}</dd>
                  </div>
                </dl>

                {garment.occasions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {garment.occasions.map((occasion) => (
                      <span
                        key={occasion}
                        className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground"
                      >
                        {occasion}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => pickCardPhoto(garment.id)}
                      disabled={uploading}
                    >
                      <ImageUp className="mr-2 h-4 w-4" />
                      {image ? 'Trocar foto' : 'Adicionar foto'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => openEditor(garment)}>Editar</Button>
                    <Button variant="ghost" size="sm" disabled={wearingId !== null} onClick={() => void recordWear(garment)}>
                      {wearingId === garment.id ? 'Registrando…' : 'Registrar uso'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDetailId(garment.id)}>
                      <Eye className="mr-2 h-4 w-4" />
                      Detalhes
                    </Button>
                    {needsProcess && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void reprocess(garment)}
                        disabled={busyReprocess}
                      >
                        {busyReprocess ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-2 h-4 w-4" />
                        )}
                        Reprocessar
                      </Button>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => void remove(garment)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Remover
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {detailGarment && (
        <GarmentDetails
          garment={detailGarment}
          busy={reprocessing === detailGarment.id}
          onClose={() => setDetailId(null)}
          onReprocess={() => void reprocess(detailGarment)}
          onReload={load}
        />
      )}
    </div>
  );
}

interface GarmentDetailsProps {
  garment: Garment;
  busy: boolean;
  onClose: () => void;
  onReprocess: () => void;
  onReload: () => Promise<void>;
}

/**
 * Tela de detalhes da peça com gerenciamento de ângulos fotográficos e status da reconstrução 3D.
 */
function GarmentDetails({ garment, busy, onClose, onReprocess, onReload }: GarmentDetailsProps) {
  const [uploadingAngle, setUploadingAngle] = useState<string | null>(null);
  const [modifyingImage, setModifyingImage] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetAngle = useRef<string>('front');

  const images = garment.images ?? [];
  const anglesPresent = images.map((img) => img.angle);

  // Ângulos essenciais variam por categoria (camisa, calçado, óculos, bolsa,
  // boné...): o mesmo mapa que guiou a captura guia aqui o que falta.
  const angleConfigs = getCategoryAngleConfigs(garment.category);
  const essentialAngles = angleConfigs.filter((c) => c.isRequired).map((c) => c.angle);
  const missingAngles = essentialAngles.filter((a) => !anglesPresent.includes(a));

  // A textura existe mesmo quando a cobertura é parcial (limited): só não
  // existe em 'none', 'incomplete_photos' ou 'failed'.
  const status = garment.asset_status;
  const texture =
    garment.asset?.provider === 'local-fabric' && status !== 'failed' && status !== 'incomplete_photos'
      ? mediaUrl(garment.asset.url)
      : null;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function downloadOriginal(imageId: string) {
    setPhotoError(null);
    setModifyingImage(imageId);
    try {
      const result = await api.download('/garments/' + garment.id + '/images/' + imageId + '/original');
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filename ?? 'foto-original';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setPhotoError('Arquivo original indisponível. Fotos antigas podem ter apenas a versão otimizada.');
    } finally {
      setModifyingImage(null);
    }
  }

  const handleAngleChange = async (imageId: string, newAngle: string) => {
    setPhotoError(null);
    setModifyingImage(imageId);
    try {
      const data = new FormData();
      data.append('angle', newAngle);
      await api.patch(`/garments/${garment.id}/images/${imageId}`, data);
      await onReload();
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'Falha ao atualizar o ângulo.');
    } finally {
      setModifyingImage(null);
    }
  };

  const handleDeleteImage = async (imageId: string) => {
    if (!window.confirm('Excluir esta fotografia?')) return;
    setModifyingImage(imageId);
    try {
      await api.delete(`/garments/${garment.id}/images/${imageId}`);
      await onReload();
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'Falha ao excluir a foto.');
    } finally {
      setModifyingImage(null);
    }
  };

  const handleTriggerUpload = (angle: string) => {
    uploadTargetAngle.current = angle;
    uploadInputRef.current?.click();
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const angle = uploadTargetAngle.current;
    setUploadingAngle(angle);
    try {
      const data = new FormData();
      data.append('file', file);
      data.append('angle', angle);
      data.append('is_primary', angle === 'front' ? 'true' : 'false');
      await api.upload(`/garments/${garment.id}/images`, data);
      await onReload();
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Falha ao enviar a foto.');
    } finally {
      setUploadingAngle(null);
    }
  };

  const angleLabels: Record<string, string> = {
    front: 'Frente',
    back: 'Costas',
    left: 'Lateral Esquerda',
    right: 'Lateral Direita',
    detail: 'Detalhe',
    side: 'Lateral',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhes de ${garment.name}`}
      onClick={onClose}
    >
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={handleUploadFile}
      />

      <div
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-background p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-4 border-b border-border/80 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase tracking-[0.25em] text-primary/80">
                {categoryLabel(garment.category)}
              </span>
              {status === 'completed' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" /> Vistas recomendadas disponíveis
                </span>
              ) : status === 'limited' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="h-3 w-3" />{' '}
                  Cobertura parcial ({essentialAngles.length - missingAngles.length}/{essentialAngles.length} vistas)
                </span>
              ) : status === 'failed' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2.5 py-0.5 text-xs font-medium text-red-700 dark:text-red-400">
                  <TriangleAlert className="h-3 w-3" /> Falha no Processamento
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
                  Sem Ativo 3D
                </span>
              )}
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold text-foreground">
              {garment.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {photoError && <p role="alert" className="mt-3 text-sm text-destructive">{photoError}</p>}
        <div className="mt-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              Fotografias por Ângulo ({images.length} cadastradas)
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => handleTriggerUpload('detail')}
              disabled={Boolean(uploadingAngle)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar foto
            </Button>
          </div>

          {images.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              Nenhuma fotografia enviada para esta peça. Envie fotos dos 4 ângulos para aplicar as vistas fotografadas à malha 3D.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {images.map((img) => {
                const src = mediaUrl(img.thumbnail_url ?? img.url);
                const isWorking = modifyingImage === img.id;

                return (
                  <div
                    key={img.id}
                    className="relative flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-muted/30 p-2"
                  >
                    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-background">
                      {src ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={src}
                          alt={img.angle}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center text-xs text-muted-foreground">
                          Sem imagem
                        </div>
                      )}
                      {img.is_primary && (
                        <span className="absolute left-1.5 top-1.5 rounded bg-primary/90 px-1.5 py-0.5 text-[9px] font-semibold text-primary-foreground shadow-sm">
                          Principal
                        </span>
                      )}
                    </div>

                    <div className="mt-2 space-y-1.5">
                      {/* Seletor de classificação de ângulo */}
                      <select
                        value={img.angle}
                        onChange={(e) => handleAngleChange(img.id, e.target.value)}
                        disabled={isWorking}
                        className="w-full rounded border border-input bg-background px-1.5 py-1 text-[11px] font-medium text-foreground"
                      >
                        <option value="front">Frente</option>
                        <option value="back">Costas</option>
                        <option value="left">Lateral Esquerda</option>
                        <option value="right">Lateral Direita</option>
                        <option value="detail">Detalhe</option>
                      </select>

                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <Button type="button" variant="ghost" size="sm" disabled={Boolean(modifyingImage)}
                          className="h-6 px-1.5 text-[10px]" onClick={() => void downloadOriginal(img.id)}>Baixar original</Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-[10px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => handleDeleteImage(img.id)}
                          disabled={isWorking}
                        >
                          <Trash2 className="mr-1 h-3 w-3" /> Excluir
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Ângulos recomendados */}
        {missingAngles.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-3 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
              <TriangleAlert className="h-4 w-4" /> Ângulos ausentes para cobertura fotográfica completa:
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Envie fotos dos ângulos abaixo para que a peça não repita texturas aproximadas no provador:
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {missingAngles.map((angle) => (
                <Button
                  key={angle}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-amber-500/40 hover:bg-amber-500/10"
                  onClick={() => handleTriggerUpload(angle)}
                  disabled={uploadingAngle === angle}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  {uploadingAngle === angle ? 'Enviando…' : `Enviar ${angleLabels[angle] ?? angle}`}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Textura do Provador (Atlas 360°) */}
        {texture && (
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Mapa de Textura Tridimensional Gerado
            </h3>
            <div className="mt-2 overflow-hidden rounded-xl border border-border bg-muted/20 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={texture}
                alt="Mapa 360°"
                className="aspect-[2/1] w-full rounded-lg bg-black/5 object-cover"
              />
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Amostras do tecido nas regiões aproveitáveis das fotos.
              </p>
            </div>
          </div>
        )}

        {/* Rodapé e ações */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4">
          <span className="text-xs text-muted-foreground">
            {garment.asset?.error_message ? (
              <span className="text-amber-600">{garment.asset.error_message}</span>
            ) : (
              <span>Versão do modelo: {garment.asset?.version ?? 1}</span>
            )}
          </span>

          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Fechar
            </Button>
            <Button
              size="sm"
              onClick={onReprocess}
              disabled={busy || images.length === 0}
              title={images.length > 0 ? undefined : 'Adicione fotos para processar'}
            >
              {busy ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Atualizar modelo no provador
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
