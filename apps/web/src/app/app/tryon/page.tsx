'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Download,
  AlertTriangle,
  Info,
  Heart,
  Layers,
  Loader2,
  Plus,
  Save,
  Search,
  Shirt,
  Sparkles,
  User,
  X,
} from 'lucide-react';

import { garmentRenderCategory } from '@/components/avatar/garment-layer';
import { AvatarCanvas } from '@/components/avatar/avatar-canvas';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api, loadWardrobe, mediaUrl } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { profileToDraft, toRig, type AvatarProfile } from '@/lib/avatar';
import { categoryLabel, colorHex, type Garment } from '@/lib/types';

type Selection = Record<string, string | null>;
type SavedOutfit = {
  id: string;
  name: string;
  is_favorite: boolean;
  items: { garment_id: string; is_visible: boolean; sort_order: number }[];
};
type OutfitPage = { data: SavedOutfit[]; meta: { totalPages: number } };

const EMPTY_SELECTION: Selection = {
  tops: null,
  bottoms: null,
  dresses: null,
  outerwear: null,
  footwear: null,
  accessories: null,
  eyewear: null,
  headwear: null,
  bags: null,
  jewelry: null,
  belt: null,
  watch: null,
};

const CATEGORY_TABS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Todas as peças' },
  { value: 'tops', label: 'Partes de cima' },
  { value: 'bottoms', label: 'Partes de baixo' },
  { value: 'dresses', label: 'Vestidos' },
  { value: 'outerwear', label: 'Sobreposições' },
  { value: 'footwear', label: 'Calçados' },
  { value: 'accessories', label: 'Acessórios' },
];

const RENDER_ORDER = ['bottoms', 'tops', 'dresses', 'outerwear', 'footwear', 'belt',
  'eyewear', 'headwear', 'bags', 'jewelry', 'watch', 'accessories'];

function orderedGarments(selection: Selection, garments: Garment[]) {
  return RENDER_ORDER
    .map((slot) => garments.find((garment) => garment.id === selection[slot]))
    .filter((garment): garment is Garment => Boolean(garment));
}

function slotForGarment(garment: Garment): string {
  return garmentRenderCategory(garment) ?? 'accessories';
}

function selectGarments(ids: string[], garments: Garment[]): Selection {
  const next = { ...EMPTY_SELECTION };
  const available = new Map(garments.map((garment) => [garment.id, garment]));
  for (const id of ids) {
    const garment = available.get(id);
    if (garment) next[slotForGarment(garment)] = id;
  }
  if (next.dresses) {
    next.tops = null;
    next.bottoms = null;
  }
  return next;
}

const OUTFIT_LAYERS: Record<string, string> = {
  tops: 'base', bottoms: 'bottom', dresses: 'dress', outerwear: 'outerwear',
  footwear: 'footwear', headwear: 'accessory_head', eyewear: 'eyewear', bags: 'bag',
};

function GarmentSwatch({ garment, className }: { garment: Garment; className: string }) {
  const photo = garment.images?.find((item) => item.is_primary) ?? garment.images?.[0];
  const src = mediaUrl(photo?.thumbnail_url ?? photo?.url ?? null);

  return (
    <span className={`block shrink-0 overflow-hidden border border-black/10 bg-muted ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span
          className="block h-full w-full"
          style={{ backgroundColor: colorHex(garment.primary_color) }}
        />
      )}
    </span>
  );
}

export default function TryOnPage() {
  const [avatar, setAvatar] = useState<AvatarProfile | null>(null);
  const [garments, setGarments] = useState<Garment[]>([]);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filtros do painel de peças
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');

  // Modal para Salvar Look
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [outfitName, setOutfitName] = useState('');
  const [savingOutfit, setSavingOutfit] = useState(false);
  const [savedLooks, setSavedLooks] = useState<OutfitPage | null>(null);
  const [lookPage, setLookPage] = useState(1);
  const [looksRefreshing, setLooksRefreshing] = useState(false);
  const [looksError, setLooksError] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [snapshotPending, setSnapshotPending] = useState(false);
  const [saveAsFavorite, setSaveAsFavorite] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const favoritesFilter = useRef(false);
  const savedLooksRequest = useRef(0);
  const [favoritePending, setFavoritePending] = useState<string | null>(null);
  const [comparison, setComparison] = useState<{ look: SavedOutfit; selection: Selection; viewingSaved: boolean } | null>(null);
  const [referencePending, setReferencePending] = useState<string | null>(null);

  const measurements = useMemo(() => (avatar ? profileToDraft(avatar) : null), [avatar]);
  const rig = useMemo(() => (measurements ? toRig(measurements) : null), [measurements]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profiles, garmentPage] = await Promise.all([
        api.get<AvatarProfile[]>('/users/me/avatars'),
        loadWardrobe(),
      ]);
      const profile = profiles.find((item) => item.is_default) ?? profiles[0] ?? null;
      setAvatar(profile);
      setGarments(garmentPage ?? []);

      const params = new URLSearchParams(window.location.search);
      const rawItems = params.get('items');
      if (rawItems && garmentPage?.length) {
        setSelection(selectGarments(rawItems.split(','), garmentPage));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar o provador.');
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

  const loadSavedLooks = useCallback(async (page: number) => {
    const request = ++savedLooksRequest.current;
    const filter = favoritesFilter.current;
    setLooksRefreshing(true);
    setLooksError(null);
    try {
      const results = await api.get<OutfitPage>('/outfits', { page, limit: 20, is_favorite: filter || undefined });
      if (request !== savedLooksRequest.current) return;
      setSavedLooks(results);
      setLookPage(page);
    } catch (err) {
      if (request === savedLooksRequest.current) setLooksError(err instanceof Error ? err.message : 'Falha ao carregar os looks salvos.');
    } finally {
      if (request === savedLooksRequest.current) setLooksRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadSavedLooks(1); }, [favoritesOnly, loadSavedLooks]);

  async function favorite(look: SavedOutfit) {
    if (favoritePending) return;
    setFavoritePending(look.id);
    setLooksError(null);
    try {
      await api.put('/outfits/' + look.id, { is_favorite: !look.is_favorite });
      await loadSavedLooks(favoritesFilter.current ? 1 : lookPage);
    } catch (err) {
      setLooksError(err instanceof Error ? err.message : 'Não foi possível atualizar o favorito.');
    } finally {
      setFavoritePending(null);
    }
  }

  function reopenLook(look: SavedOutfit, compare = false) {
    const ids = look.items.filter((item) => item.is_visible)
      .sort((a, b) => a.sort_order - b.sort_order).map((item) => item.garment_id);
    const available = ids.filter((id) => garments.some((garment) => garment.id === id));
    if (!available.length) {
      setNotice('As peças desse look não estão disponíveis no guarda-roupa.');
      return;
    }
    const outfit = selectGarments(available, garments);
    if (compare) {
      setComparison({ look, selection: outfit, viewingSaved: false });
      setNotice('Alterne entre o look atual e o salvo no mesmo ângulo.');
      return;
    }
    setComparison(null);
    setSelection(outfit);
    setNotice(available.length === ids.length ? `Look “${look.name}” aberto.` : 'Look aberto com as peças que ainda estão disponíveis.');
  }

  const wornGarments = useMemo(() => orderedGarments(selection, garments), [garments, selection]);
  const previewGarments = comparison?.viewingSaved
    ? orderedGarments(comparison.selection, garments)
    : wornGarments;

  const filteredGarments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return garments.filter((g) => {
      const matchesTab =
        activeTab === 'all'
          ? true
          : activeTab === 'accessories'
          ? ['accessories', 'eyewear', 'headwear', 'bags', 'jewelry'].includes(g.category)
          : g.category === activeTab;
      const matchesSearch =
        !term ||
        g.name.toLowerCase().includes(term) ||
        (g.brand ?? '').toLowerCase().includes(term) ||
        (g.material ?? '').toLowerCase().includes(term);
      return matchesTab && matchesSearch;
    });
  }, [garments, activeTab, search]);

  function toggle(slot: string, garmentId: string) {
    setComparison(null);
    const garment = garments.find((item) => item.id === garmentId);
    setNotice(garment && !garmentRenderCategory(garment)
      ? 'Esta peça pode compor o look. A visualização 3D ainda não cobre este tipo de acessório.'
      : null);
    setSelection((current) => {
      const next: Selection = { ...current };
      next[slot] = current[slot] === garmentId ? null : garmentId;
      if (next[slot]) {
        if (slot === 'dresses') {
          next.tops = null;
          next.bottoms = null;
        }
        if (slot === 'tops' || slot === 'bottoms') {
          next.dresses = null;
        }
      }
      return next;
    });
  }

  function clearAll() {
    setComparison(null);
    setSelection({ ...EMPTY_SELECTION });
  }

  async function downloadReference(garment: Garment) {
    const image = garment.images.find((item) => item.is_primary) ?? garment.images[0];
    if (!image || referencePending) return;
    setReferencePending(garment.id);
    setError(null);
    try {
      const { blob, filename } = await api.download(`/garments/${garment.id}/images/${image.id}/original`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename ?? 'foto-original';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'O original da peça está indisponível.');
    } finally {
      setReferencePending(null);
    }
  }

  async function downloadLook() {
    if (snapshotPending) return;
    const canvas = stage.current?.querySelector('canvas');
    if (!canvas?.width || !canvas.height) {
      setError('O avatar ainda não está pronto para baixar a foto.');
      return;
    }
    setSnapshotPending(true);
    setError(null);
    try {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Não foi possível gerar a foto do look.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'vesteai-look.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setError('Não foi possível gerar a foto do look. Aguarde o avatar carregar e tente novamente.');
    } finally {
      setSnapshotPending(false);
    }
  }

  async function handleSaveOutfit() {
    if (savingOutfit || !outfitName.trim()) return;
    if (wornGarments.length === 0) return;

    setSavingOutfit(true);
    setError(null);
    try {
      await api.post('/outfits', {
        name: outfitName.trim(),
        is_favorite: saveAsFavorite,
        avatar_id: avatar?.id || null,
        items: wornGarments.map((g, idx) => ({
          garment_id: g.id,
          layer: OUTFIT_LAYERS[slotForGarment(g)] ?? 'accessory_body',
          sort_order: idx,
        })),
      });
      setNotice('Look salvo com sucesso no seu perfil!');
      setSaveModalOpen(false);
      setOutfitName('');
      setSaveAsFavorite(false);
      await loadSavedLooks(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar o look.');
    } finally {
      setSavingOutfit(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-primary/70">Provador Virtual 3D</p>
          <h1 className="mt-2 font-display text-3xl text-foreground">O look no seu avatar</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Modelo humano tridimensional anatômico com iluminação de estúdio. Selecione peças do
            seu guarda-roupa, verifique as camadas e gire livremente em 360°.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/app/avatar">
              <User className="mr-2 h-4 w-4" />
              Ajustar corpo
            </Link>
          </Button>
          {wornGarments.length > 0 && (
            <>
              <Button onClick={() => { setSaveAsFavorite(false); setSaveModalOpen(true); }}>
                <Save className="mr-2 h-4 w-4" />
                Salvar look atual
              </Button>
              <Button variant="ghost" onClick={clearAll}>
                <X className="mr-2 h-4 w-4" />
                Limpar
              </Button>
            </>
          )}
        </div>
      </header>

      <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium">Looks salvos</summary>
        <div className="mt-3 space-y-3">
          {looksError && <p role="alert" className="text-sm text-destructive">{looksError}</p>}
          {looksError && <Button size="sm" variant="outline" onClick={() => void loadSavedLooks(lookPage)}>Tentar novamente</Button>}
          {looksRefreshing && <p role="status" className="text-sm text-muted-foreground">Carregando looks…</p>}
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={favoritesOnly} disabled={favoritePending !== null}
              onChange={(event) => {
                favoritesFilter.current = event.target.checked;
                savedLooksRequest.current++;
                setFavoritesOnly(event.target.checked);
              }} /> Mostrar apenas favoritos
          </label>
          {!looksRefreshing && !looksError && savedLooks?.data.length === 0 &&
            <p className="text-sm text-muted-foreground">{favoritesOnly ? 'Marque um look com o coração para vê-lo aqui.' : 'Os looks que você salvar aparecem aqui.'}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {savedLooks?.data.map((look) => (
              <div key={look.id} className="flex flex-wrap items-center gap-1 rounded-xl border p-2">
                <Button size="sm" variant="ghost" disabled={loading || !avatar}
                  className="mr-auto h-auto min-w-0 whitespace-normal text-left"
                  onClick={() => reopenLook(look)}>{look.name}</Button>
                <Button size="sm" variant="outline" disabled={loading || !avatar || wornGarments.length === 0}
                  onClick={() => reopenLook(look, true)} aria-label={`Comparar ${look.name}`}>Comparar</Button>
                <Button size="icon" variant="ghost" aria-label={look.is_favorite ? `Remover ${look.name} dos favoritos` : `Favoritar ${look.name}`}
                  aria-pressed={look.is_favorite} disabled={favoritePending !== null} onClick={() => void favorite(look)}>
                  <Heart className={look.is_favorite ? 'h-4 w-4 fill-primary text-primary' : 'h-4 w-4'} />
                </Button>
              </div>
            ))}
          </div>
          {(savedLooks?.meta.totalPages ?? 0) > 1 && (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" disabled={looksRefreshing || lookPage === 1}
                onClick={() => void loadSavedLooks(lookPage - 1)}>Anterior</Button>
              <Button size="sm" variant="ghost" disabled={looksRefreshing || lookPage >= (savedLooks?.meta.totalPages ?? 0)}
                onClick={() => void loadSavedLooks(lookPage + 1)}>Próxima</Button>
            </div>
          )}
        </div>
      </details>

      {notice && (
        <p className="rounded-lg bg-emerald-500/10 px-4 py-2 text-sm text-emerald-700 dark:text-emerald-400" role="status">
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
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando avatar anatômico e guarda-roupa…
        </p>
      )}

      {!loading && !avatar && (
        <Card>
          <CardHeader>
            <CardTitle>Você ainda não tem um avatar</CardTitle>
            <CardDescription>
              O provador precisa das suas medidas para gerar o modelo tridimensional.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/app/avatar">
                <Plus className="mr-2 h-4 w-4" />
                Criar meu avatar
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && avatar && rig && (
        <div className="grid gap-6 xl:grid-cols-[1fr,minmax(0,440px)]">
          {/* Palco 3D Central */}
          <div className="space-y-3">
            {comparison && <div className="flex flex-wrap items-center gap-2 rounded-xl border p-2" aria-label="Comparação de looks">
              <Button size="sm" variant={!comparison.viewingSaved ? 'secondary' : 'ghost'} aria-pressed={!comparison.viewingSaved}
                onClick={() => setComparison({ ...comparison, viewingSaved: false })}>Look atual</Button>
              <Button size="sm" variant={comparison.viewingSaved ? 'secondary' : 'ghost'} aria-pressed={comparison.viewingSaved}
                onClick={() => setComparison({ ...comparison, viewingSaved: true })}>{comparison.look.name}</Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setComparison(null)}>Encerrar comparação</Button>
            </div>}
            <div ref={stage} className="stage-surface relative h-[65vh] min-h-[500px] overflow-hidden rounded-2xl border border-border/80 shadow-[var(--shadow-float)] xl:h-[calc(100vh-8rem)]">
              <AvatarCanvas allowSnapshot rig={rig} garments={previewGarments} className="h-full w-full" />

              <div className="pointer-events-none absolute left-4 top-4 rounded-full bg-white/85 px-3 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur">
                {previewGarments.length} peça(s) vestida(s)
              </div>

              {measurements && (
                <div className="pointer-events-none absolute bottom-16 left-4 rounded-lg bg-white/85 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur hidden sm:block">
                  {measurements.height_cm} cm · ombros {measurements.shoulders_cm} · tórax {measurements.chest_cm}
                  {' '}· cintura {measurements.waist_cm} · quadril {measurements.hips_cm}
                </div>
              )}
            </div>
            {previewGarments.length > 0 && (
              <Button variant="outline" onClick={() => void downloadLook()} disabled={snapshotPending}>
                <Download className="mr-2 h-4 w-4" />
                Baixar foto do look
              </Button>
            )}
            {previewGarments.some((garment) => garment.images.length > 0) && (
              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-sm font-medium">Fotos das peças</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {previewGarments.filter((garment) => garment.images.length > 0).map((garment) => (
                    <div key={garment.id} className="flex items-center gap-3">
                      <GarmentSwatch garment={garment} className="h-16 w-16 rounded-lg" />
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium">{garment.name}</p>
                        {garment.asset?.provider !== 'local-fabric' && (
                          <p className="text-xs text-muted-foreground">A foto original está disponível para conferir os detalhes.</p>
                        )}
                        <Button size="sm" variant="ghost" className="-ml-2" disabled={referencePending !== null}
                          onClick={() => void downloadReference(garment)}>Baixar foto original</Button>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}

            <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
              <span className="flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 text-primary" />
                Arraste com o mouse ou toque para girar 360°. Use os botões abaixo para vistas rápidas.
              </span>
              <Link href="/app/avatar" className="font-medium text-primary hover:underline">
                Alterar silhueta do corpo →
              </Link>
            </div>
          </div>

          {/* Painel Lateral: Peças Vestidas + Guarda-Roupa */}
          <div className="space-y-4">
            {/* Peças Vestidas (Camadas ativas) */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-primary" /> Peças no Look
                  </span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {wornGarments.length} camada(s)
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {wornGarments.length === 0 ? (
                  <p className="py-2 text-center text-xs text-muted-foreground">
                    Nenhuma peça vestida. Selecione roupas da lista abaixo para experimentar.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {wornGarments.map((garment) => {
                      const slot = slotForGarment(garment);
                      const isComplete = garment.asset_status === 'completed';
                      return (
                        <li
                          key={garment.id}
                          className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2"
                        >
                          <GarmentSwatch garment={garment} className="h-10 w-10 rounded-md" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-foreground">
                              {garment.name}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span>{categoryLabel(garment.category)}</span>
                              {isComplete ? (
                                <span className="inline-flex items-center gap-0.5 text-emerald-600">
                                  <CheckCircle2 className="h-3 w-3" /> 360°
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 text-amber-600">
                                  <AlertTriangle className="h-3 w-3" /> Parcial
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggle(slot, garment.id)}
                            className="rounded-md p-1 text-muted-foreground transition-colors hover:text-destructive"
                            aria-label={`Remover ${garment.name}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Catálogo do Guarda-Roupa com busca e filtro */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Escolher do Guarda-Roupa</CardTitle>
                <div className="mt-2 space-y-2">
                  {/* Busca */}
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="text"
                      placeholder="Buscar por nome, marca ou tecido…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="w-full rounded-md border border-input bg-background pl-8 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>

                  {/* Tabs de categoria */}
                  <div className="flex flex-wrap gap-1 pt-1">
                    {CATEGORY_TABS.map((tab) => (
                      <button
                        key={tab.value}
                        type="button"
                        onClick={() => setActiveTab(tab.value)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          activeTab === tab.value
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted/60 text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="max-h-[380px] overflow-y-auto space-y-2 pt-0">
                {filteredGarments.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    <Shirt className="mx-auto mb-2 h-5 w-5 opacity-40" />
                    Nenhuma peça encontrada com os filtros selecionados.
                  </div>
                ) : (
                  filteredGarments.map((garment) => {
                    const slot = slotForGarment(garment);
                    const isWorn = selection[slot] === garment.id;
                    const isComplete = garment.asset_status === 'completed';
                    const isLimited = garment.asset_status === 'limited';

                    return (
                      <div
                        key={garment.id}
                        onClick={() => toggle(slot, garment.id)}
                        className={`flex cursor-pointer items-center gap-3 rounded-xl border p-2.5 transition-all ${
                          isWorn
                            ? 'border-primary bg-primary/[0.06] shadow-sm'
                            : 'border-border/80 bg-background hover:border-border hover:bg-accent/40'
                        }`}
                      >
                        <GarmentSwatch garment={garment} className="h-11 w-11 rounded-lg" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {garment.name}
                            </p>
                            {isWorn && (
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                                <Check className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                            <span>{categoryLabel(garment.category)}</span>
                            {garment.brand && <span>· {garment.brand}</span>}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            {isComplete ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                                360° Alta Fidelidade
                              </span>
                            ) : isLimited ? (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                                Textura Parcial
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                Cor Cadastrada
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* Banner da Estilista IA */}
            <Card className="bg-primary/5 border-primary/20">
              <CardContent className="flex items-start gap-3 py-3.5 text-xs">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="space-y-0.5">
                  <p className="font-medium text-foreground">Sugestão de combinações inteligentes</p>
                  <p className="text-muted-foreground">
                    A Estilista IA analisa paletas e ocasiões para criar looks automáticos.
                  </p>
                  <Link
                    href="/app/stylist"
                    className="inline-flex items-center gap-1 pt-1 font-semibold text-primary hover:underline"
                  >
                    Abrir Estilista IA →
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Modal para Salvar Look */}
      {saveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <form className="w-full max-w-md rounded-2xl border border-border bg-background p-6 shadow-xl"
            role="dialog" aria-modal="true" aria-labelledby="save-look-title"
            onSubmit={(event) => { event.preventDefault(); void handleSaveOutfit(); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !savingOutfit) setSaveModalOpen(false);
            }}>
            <h3 id="save-look-title" className="font-display text-lg font-semibold text-foreground">Salvar Look</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Dê um nome para esta combinação com {wornGarments.length} peça(s) vestidas.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="outfit-name" className="text-xs font-medium text-foreground">Nome do look</label>
                <input
                  id="outfit-name"
                  type="text"
                  maxLength={100}
                  placeholder="Ex.: Look Trabalho Casual, Jantar Formal…"
                  value={outfitName}
                  onChange={(e) => setOutfitName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  autoFocus
                />
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={saveAsFavorite} disabled={savingOutfit}
                  onChange={event => setSaveAsFavorite(event.target.checked)} />
                Marcar como favorito
              </label>

              <div className="rounded-lg bg-muted/50 p-2.5 text-xs text-muted-foreground">
                <p className="font-medium text-foreground mb-1">Peças inclusas:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {wornGarments.map((g) => (
                    <li key={g.id}>
                      {g.name} ({categoryLabel(g.category)})
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" disabled={savingOutfit} onClick={() => setSaveModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={savingOutfit || !outfitName.trim()}>
                {savingOutfit ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Confirmar e Salvar
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
