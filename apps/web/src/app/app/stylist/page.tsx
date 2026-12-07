'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Loader2, RotateCcw, Send, Shirt, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, loadWardrobe, mediaUrl } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { categoryLabel, type Garment, type RecommendationResult, type UserProfile } from '@/lib/types';

const EXAMPLES = [
  'Vou jantar em um restaurante à noite. Quero algo casual e elegante.',
  'Preciso de um look confortável para trabalhar no escritório.',
  'Vou a um casamento durante o dia.',
];

interface Turn {
  request: string;
  response: RecommendationResult;
}

type HistoryEntry = { id: string; event_description: string; created_at: string };

const PREFERENCE_FIELDS = [
  ['preferred_styles', 'Estilos favoritos'],
  ['avoided_styles', 'Estilos que você evita'],
  ['favorite_colors', 'Cores favoritas'],
  ['avoided_colors', 'Cores que você evita'],
] as const;
type PreferenceKey = typeof PREFERENCE_FIELDS[number][0];
const EMPTY_PREFERENCES: Record<PreferenceKey, string> = {
  preferred_styles: '', avoided_styles: '', favorite_colors: '', avoided_colors: '',
};

export default function StylistPage() {
  const [description, setDescription] = useState('');
  const [useWeather, setUseWeather] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [duration, setDuration] = useState('');
  const [maxLooks, setMaxLooks] = useState(3);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [activeLook, setActiveLook] = useState<string | null>(null);
  const [wardrobe, setWardrobe] = useState<Garment[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState(EMPTY_PREFERENCES);
  const [preferencesStatus, setPreferencesStatus] = useState<'loading' | 'ready' | 'saving' | 'error'>('loading');
  const [preferencesMessage, setPreferencesMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ratingLook, setRatingLook] = useState<string | null>(null);
  const [ratingMessage, setRatingMessage] = useState('');
  const conversationEnd = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const latest = turns.at(-1)?.response;
  const garmentById = useMemo(() => new Map(wardrobe.map((item) => [item.id, item])), [wardrobe]);

  useEffect(() => {
    const token = getSession().accessToken;
    if (!token) return;
    api.setToken(token);
    let mounted = true;
    void loadWardrobe().then((items) => { if (mounted) setWardrobe(items); }).catch(() => undefined);
    void api.get<HistoryEntry[]>('/ai/history', { consultations_only: true, limit: 10 })
      .then((items) => {
        if (mounted) setHistory((current) => {
          const recent = new Set(current.map((item) => item.id));
          return [...current, ...items.filter((item) => !recent.has(item.id))].slice(0, 10);
        });
      })
      .catch(() => undefined);
    void api.get<UserProfile>('/users/me/profile').then((value) => {
      if (mounted) setProfile(value);
    }).catch(() => undefined);
    void api.get<Record<PreferenceKey, string[]>>('/users/me/style-preferences').then((value) => {
      if (!mounted) return;
      setPreferences({
        preferred_styles: value.preferred_styles.join(', '), avoided_styles: value.avoided_styles.join(', '),
        favorite_colors: value.favorite_colors.join(', '), avoided_colors: value.avoided_colors.join(', '),
      });
      setPreferencesStatus('ready');
    }).catch(() => {
      if (mounted) {
        setPreferencesStatus('error');
        setPreferencesMessage('Não foi possível carregar suas preferências. Recarregue a página para tentar novamente.');
      }
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (turns.length > 1) conversationEnd.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [turns.length]);

  async function send(
    text: string,
    options: { regenerate?: boolean; lookId?: string; preferredId?: string } = {}
  ) {
    if (busy) return;
    const request = text.trim();
    if (request.length < 5) {
      setError('Descreva a ocasião ou o ajuste em pelo menos 5 caracteres.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await api.post<RecommendationResult>('/ai/recommend', {
        event: { description: request },
        previous_history_id: latest?.history_id ?? null,
        previous_recommendation_id: options.lookId ?? activeLook,
        preferred_garment_id: options.preferredId ?? null,
        regenerate: options.regenerate ?? false,
        use_weather: useWeather,
        starts_at: startsAt || null,
        duration_hours: duration ? Number(duration) : null,
        max_recommendations: maxLooks,
      });
      setTurns((previous) => [...previous, { request, response }]);
      const id = response.history_id;
      if (id) setHistory((items) => [{ id, event_description: request, created_at: response.generated_at }, ...items].slice(0, 10));
      setActiveLook(response.recommendations[0]?.id ?? null);
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível gerar a recomendação.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(description);
  }

  async function rate(lookId: string, rating: number) {
    const historyId = latest?.history_id;
    if (!historyId || ratingLook) return;
    setRatingLook(lookId);
    setRatingMessage('');
    try {
      await api.post('/ai/feedback', { history_id: historyId, recommendation_id: lookId, action: 'rated', rating });
      setTurns((items) => items.map((item) => item.response.history_id === historyId ? {
        ...item, response: { ...item.response, recommendations: item.response.recommendations.map((look) =>
          look.id === lookId ? { ...look, rating } : look) },
      } : item));
      setRatingMessage('Avaliação salva.');
    } catch (err) {
      setRatingMessage(err instanceof Error ? err.message : 'Não foi possível salvar a avaliação.');
    } finally {
      setRatingLook(null);
    }
  }

  function resetConversation() {
    setTurns([]);
    setDescription('');
    setActiveLook(null);
    setError(null);
    editor.current?.focus();
  }

  async function resumeConversation(id: string) {
    if (!id || busy) return;
    const entry = history.find((item) => item.id === id);
    if (!entry) return;
    setBusy(true);
    setError(null);
    try {
      const response = await api.get<RecommendationResult>('/ai/history/' + id);
      setTurns([{ request: entry.event_description, response }]);
      setActiveLook(response.recommendations[0]?.id ?? null);
      setDescription('');
      setStartsAt('');
      setDuration('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir esta conversa.');
    } finally {
      setBusy(false);
    }
  }

  async function savePreferences(event: FormEvent) {
    event.preventDefault();
    setPreferencesStatus('saving');
    setPreferencesMessage('');
    try {
      const payload = Object.fromEntries(PREFERENCE_FIELDS.map(([key]) => [
        key, [...new Set(preferences[key].split(',').map((value) => value.trim()).filter(Boolean))],
      ]));
      await api.put('/users/me/style-preferences', payload);
      setPreferencesMessage('Preferências salvas para as próximas consultas.');
    } catch (err) {
      setPreferencesMessage(err instanceof Error ? err.message : 'Não foi possível salvar suas preferências.');
    } finally {
      setPreferencesStatus('ready');
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-border bg-gradient-to-br from-primary/10 via-card to-accent/40 px-5 py-7 sm:p-9">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-primary"><Sparkles className="h-4 w-4" /> VesteAI</p>
          <h1 className="mt-2 font-display text-4xl text-foreground sm:text-5xl">Consultor de estilo</h1>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
            Conte aonde você vai, como quer se vestir ou qual peça quer usar.
          </p>
        </div>
        {latest && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={resetConversation}>
            <RotateCcw className="mr-2 h-4 w-4" /> Nova conversa
          </Button>
        )}
      </header>
      {history.length > 0 && (
        <label className="flex flex-col gap-2 text-sm font-medium sm:flex-row sm:items-center">
          Conversas recentes
          <select value={latest?.history_id ?? ''} disabled={busy} onChange={(event) => void resumeConversation(event.target.value)}
            className="min-w-0 rounded-md border border-input bg-background px-3 py-2 sm:max-w-md">
            <option value="">Escolha uma conversa</option>
            {history.map((item) => (
              <option key={item.id} value={item.id}>{item.event_description.slice(0, 80)}</option>
            ))}
          </select>
        </label>
      )}

      {turns.length === 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Exemplos de pedidos">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" disabled={busy}
              className="rounded-2xl border border-border bg-card px-4 py-2.5 text-left text-sm text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
              onClick={() => { setDescription(example); editor.current?.focus(); }}>
              {example}
            </button>
          ))}
        </div>
      )}

      <section aria-label="Conversa" className="space-y-5">
        {turns.map((turn, index) => {
          const isLatest = index === turns.length - 1;
          return (
            <article key={turn.response.history_id ?? index} className="space-y-4" ref={isLatest ? conversationEnd : undefined}>
              <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm text-primary-foreground">{turn.request}</p>
              {!isLatest && (
                <p className="max-w-2xl rounded-2xl rounded-tl-md border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
                  {turn.response.recommendations[0]?.description ?? 'Sem combinação disponível para esse pedido.'}
                </p>
              )}
            </article>
          );
        })}

        {latest && (
          <>
            {ratingMessage && <p role="status" className="text-sm text-muted-foreground">{ratingMessage}</p>}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-foreground">{latest.parsed_event.event_type ?? 'Sua ocasião'}</span>
              {latest.parsed_event.dress_code && <span className="text-muted-foreground">· {latest.parsed_event.dress_code}</span>}
              {latest.parsed_event.weather?.temperature != null && <span className="text-muted-foreground">· {Math.round(latest.parsed_event.weather.temperature)}°C</span>}
              <span className="text-xs text-muted-foreground">· {latest.provider === 'openai' ? 'OpenAI' : 'Análise do acervo'}</span>
            </div>
            {latest.recommendations.length === 0 && (
              <p className="rounded-2xl border border-border bg-card p-4 text-sm">
                {latest.parsed_event.assumptions.find((assumption) => assumption.includes('guarda-roupa está vazio'))
                  ?? 'Não encontrei outra combinação para este pedido. Experimente ajustar uma preferência ou escolher outra peça.'}
              </p>
            )}
            {latest.recommendations.map((look) => (
              <article key={look.id} className="space-y-4 rounded-3xl border border-border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl">{look.name}</h2>
                    <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">{look.description}</p>
                  </div>
                  <Button type="button" variant={activeLook === look.id ? 'secondary' : 'outline'} size="sm"
                    aria-pressed={activeLook === look.id} disabled={busy}
                    onClick={() => { setActiveLook(look.id); editor.current?.focus(); }}>
                    {activeLook === look.id ? 'Look em conversa' : 'Ajustar este look'}
                  </Button>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {look.items.map((item) => {
                    const garment = garmentById.get(item.garment_id);
                    const name = item.garment_name ?? garment?.name ?? 'Peça do guarda-roupa';
                    const photo = mediaUrl(item.photo_url);
                    return (
                      <li key={item.garment_id} className="overflow-hidden rounded-2xl border border-border bg-background">
                        <div className="grid aspect-[5/4] place-items-center overflow-hidden bg-muted">
                          {photo
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={photo} alt={name} className="h-full w-full object-contain" loading="lazy" />
                            : <Shirt aria-hidden="true" className="h-9 w-9 text-muted-foreground/50" />}
                        </div>
                        <div className="space-y-2 p-3">
                          <h3 className="font-semibold text-foreground">{name}</h3>
                          <p className="text-sm leading-relaxed text-muted-foreground">{item.reasoning}</p>
                          {item.alternatives?.some((id) => garmentById.has(id)) && (
                            <details className="text-xs">
                              <summary className="cursor-pointer font-medium text-primary">Substituir peça</summary>
                              <div className="mt-2 flex flex-wrap gap-1">
                                {item.alternatives.map((id) => {
                                  const option = garmentById.get(id);
                                  if (!option) return null;
                                  return (
                                    <Button key={id} type="button" size="sm" variant="ghost" disabled={busy}
                                      onClick={() => void send('Use ' + option.name + ' no lugar de ' + name + '.', { lookId: look.id, preferredId: id })}>
                                      {option.name}
                                    </Button>
                                  );
                                })}
                              </div>
                            </details>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {look.missing_categories.length > 0 && (
                  <p className="rounded-xl bg-accent/50 p-3 text-sm">Faltam peças de {look.missing_categories.map(categoryLabel).join(', ').toLowerCase()} para completar a combinação.</p>
                )}
                {look.reasoning && look.reasoning !== look.description && <p className="text-sm text-muted-foreground">{look.reasoning}</p>}
                {look.warnings.filter((warning) => !warning.startsWith('Categorias sem peças')).map((warning) => (
                  <p key={warning} className="text-xs text-muted-foreground">{warning}</p>
                ))}
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Link className="mr-auto inline-flex items-center gap-2 font-medium text-primary hover:underline"
                    href={'/app/tryon?items=' + look.items.map((item) => item.garment_id).join(',')}>
                    Experimentar no avatar <ArrowUpRight className="h-4 w-4" />
                  </Link>
                  <Button type="button" variant={look.rating === 5 ? 'secondary' : 'ghost'} size="sm"
                    aria-pressed={look.rating === 5} disabled={ratingLook !== null || busy}
                    onClick={() => void rate(look.id, 5)}><ThumbsUp className="mr-1.5 h-4 w-4" /> Gostei</Button>
                  <Button type="button" variant={look.rating === 1 ? 'secondary' : 'ghost'} size="sm"
                    aria-pressed={look.rating === 1} disabled={ratingLook !== null || busy}
                    onClick={() => void rate(look.id, 1)}><ThumbsDown className="mr-1.5 h-4 w-4" /> Não gostei</Button>
                </div>
                <div className="flex flex-wrap gap-1" aria-label="Ajustar combinação">
                  {['Quero algo parecido', 'Prefiro outras cores', 'Quero algo mais formal', 'Quero algo mais casual'].map((request) => (
                    <Button key={request} type="button" size="sm" variant="outline" disabled={busy}
                      onClick={() => void send(request, { lookId: look.id })}>{request}</Button>
                  ))}
                </div>
              </article>
            ))}
            {Boolean(latest.shopping_suggestions?.length) && (
              <aside className="rounded-2xl border border-border bg-card p-4 text-sm">
                <h2 className="font-semibold">Sugestões de compra</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                  {latest.shopping_suggestions?.map((suggestion) => <li key={suggestion}>{suggestion}</li>)}
                </ul>
              </aside>
            )}
            <details className="rounded-xl border border-border px-4 py-3 text-sm">
              <summary className="cursor-pointer">Como a ocasião foi interpretada</summary>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {latest.parsed_event.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}
              </ul>
            </details>
          </>
        )}
      </section>

      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm" aria-busy={busy}>
        <label htmlFor="stylist-description" className="block text-sm font-semibold">{latest ? 'O que você quer mudar?' : 'Qual é o seu plano?'}</label>
        <textarea id="stylist-description" ref={editor} value={description} maxLength={2000} rows={3} disabled={busy}
          onChange={(event) => setDescription(event.target.value)}
          className="text-field resize-y"
          placeholder={latest ? 'Troque a calça por uma bermuda…' : 'Quero um look para jantar amanhã à noite…'} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {busy && <p role="status" className="text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Criando uma combinação…</p>}
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Horário, clima e quantidade de looks</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Input type="datetime-local" label="Início (hora local)" value={startsAt} disabled={busy} onChange={(event) => setStartsAt(event.target.value)} />
            <Input type="number" label="Duração em horas" min={1} max={24} value={duration} placeholder="4" disabled={busy} onChange={(event) => setDuration(event.target.value)} />
            <Input type="number" label="Quantidade de looks" min={1} max={5} value={maxLooks} disabled={busy} onChange={(event) => setMaxLooks(Number(event.target.value) || 1)} />
          </div>
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" checked={useWeather} onChange={(event) => setUseWeather(event.target.checked)} disabled={busy} />
            Considerar o clima {profile?.default_city ? 'de ' + profile.default_city : 'da localização salva'}
          </label>
          <Link href="/app" className="mt-2 inline-flex text-xs text-primary hover:underline">Escolher cidade ou usar a localização do dispositivo</Link>
        </details>
        <div className="flex flex-wrap justify-end gap-2">
          {latest && <Button type="button" variant="outline" disabled={busy || latest.recommendations.length === 0}
            onClick={() => void send('Mostre outra combinação.', { regenerate: true })}>Gerar outro look</Button>}
          <Button type="submit" loading={busy} disabled={description.trim().length < 5}>
            <Send className="mr-2 h-4 w-4" /> {latest ? 'Enviar ajuste' : 'Montar look'}
          </Button>
        </div>
      </form>

      <details className="rounded-2xl border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-medium">Minhas preferências de estilo</summary>
        <form onSubmit={savePreferences} className="mt-3 space-y-3">
          <fieldset disabled={preferencesStatus !== 'ready'}>
            <p className="mb-3 text-muted-foreground">Separe opções por vírgulas. O consultor usa estas preferências nas próximas sugestões.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {PREFERENCE_FIELDS.map(([key, label]) => (
                <Input key={key} label={label} value={preferences[key]} maxLength={250}
                  onChange={(event) => setPreferences({ ...preferences, [key]: event.target.value })} />
              ))}
            </div>
          </fieldset>
          <Button type="submit" size="sm" variant="outline" loading={preferencesStatus === 'saving'}
            disabled={preferencesStatus !== 'ready'}>Salvar preferências</Button>
          {preferencesMessage && <p role="status" className="text-muted-foreground">{preferencesMessage}</p>}
        </form>
      </details>
    </div>
  );
}
