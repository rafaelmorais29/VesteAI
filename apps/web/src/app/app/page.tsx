'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Cloud,
  Droplets,
  Info,
  LocateFixed,
  MapPin,
  PersonStanding,
  RotateCcw,
  Search,
  Shirt,
  Sparkles,
  Thermometer,
  Wind,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api, loadWardrobe, mediaUrl } from '@/lib/api';
import { getSession } from '@/lib/auth';
import {
  categoryLabel,
  colorHex,
  type DailyLook,
  type Garment,
  type GeocodeResponse,
  type GeocodeResult,
  type Recommendation,
  type UserProfile,
  type WeatherSnapshot,
} from '@/lib/types';

interface Location { latitude: number; longitude: number; label: string; country?: string }

interface WeatherState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  snapshot?: WeatherSnapshot;
  message?: string;
  locationLabel: string;
}

interface LookState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data?: DailyLook;
  message?: string;
}

export default function DashboardPage() {
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [temperatureInput, setTemperatureInput] = useState('');
  const [manualTemperature, setManualTemperature] = useState<number | null>(null);
  const [weather, setWeather] = useState<WeatherState>({ status: 'idle', locationLabel: '—' });
  const [location, setLocation] = useState<Location | null>(null);
  const [weatherAlerts, setWeatherAlerts] = useState(true);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [geolocating, setGeolocating] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState<GeocodeResult[]>([]);
  const [manualError, setManualError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [look, setLook] = useState<LookState>({ status: 'idle' });
  const [lookIndex, setLookIndex] = useState(0);
  const [seenLooks, setSeenLooks] = useState<string[]>([]);

  useEffect(() => {
    const token = getSession().accessToken;
    if (!token) return;
    api.setToken(token);

    let active = true;
    loadWardrobe()
      .then((items) => {
        if (active) setGarments(items);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Falha ao carregar o guarda-roupa.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    // Localização já salva no perfil substitui o padrão na abertura.
    api
      .get<UserProfile>('/users/me/profile')
      .then((profile) => {
        if (active) setWeatherAlerts(profile.weather_alerts);
        if (active && profile.latitude != null && profile.longitude != null) {
          setLocation({
            latitude: profile.latitude,
            longitude: profile.longitude,
            label: profile.default_city || 'Minha localização',
            country: profile.default_country,
          });
        }
      })
      .catch(() => undefined)
      .finally(() => { if (active) setProfileLoaded(true); });

    return () => {
      active = false;
    };
  }, []);

  // Guardas de ordem: ao trocar de localização, a busca anterior ainda pode
  // terminar depois da nova e tentar sobrescrever (ex.: SP sem cache × cidade
  // com cache). Só a resposta da última chamada é aplicada.
  const weatherSeq = useRef(0);
  const lookSeq = useRef(0);

  const loadWeather = useCallback(
    async (latitude: number, longitude: number, label: string, country?: string) => {
      const seq = (weatherSeq.current += 1);
      setWeather({ status: 'loading', locationLabel: label });
      try {
        const snapshot = await api.get<WeatherSnapshot>('/weather/current', {
          latitude,
          longitude,
          city: label,
          country,
        });
        if (seq !== weatherSeq.current) return;
        setWeather({ status: 'ready', snapshot, locationLabel: label });
      } catch (err) {
        if (seq !== weatherSeq.current) return;
        setWeather({
          status: 'error',
          locationLabel: label,
          message: err instanceof Error ? err.message : 'Meteorologia indisponível.',
        });
      }
    },
    []
  );

  const loadLook = useCallback(
    async (place: Location | null, shown?: string[]) => {
      const seq = (lookSeq.current += 1);
      setLook((prev) => ({ ...prev, status: 'loading' }));
      try {
        const params: Record<string, unknown> = place
          ? { latitude: place.latitude, longitude: place.longitude, city: place.label } : {};
        if (manualTemperature !== null) params.temperature_c = manualTemperature;
        if (shown?.length) params.shown = shown.join('|');
        const data = await api.get<DailyLook>('/ai/daily-look', params);
        if (seq !== lookSeq.current) return;
        setLook((current) => ({
          status: 'ready',
          data: data.exhausted && current.data
            ? { ...current.data, exhausted: true, notes: data.notes }
            : data,
        }));
        if (!data.exhausted) setLookIndex(0);
      } catch (err) {
        if (seq !== lookSeq.current) return;
        setLook({
          status: 'error',
          message: err instanceof Error ? err.message : 'Não foi possível montar a sugestão do dia.',
        });
      }
    },
    [manualTemperature]
  );

  useEffect(() => {
    if (!profileLoaded || !getSession().accessToken) return;
    setSeenLooks([]);
    let active = true;
    async function refresh() {
      if (location && manualTemperature === null) await loadWeather(location.latitude, location.longitude, location.label, location.country);
      if (active) await loadLook(location);
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (location && document.visibilityState === 'visible') void refresh();
    }, 60 * 60 * 1000);
    return () => {
      active = false;
      weatherSeq.current += 1;
      lookSeq.current += 1;
      window.clearInterval(timer);
    };
  }, [location, profileLoaded, loadWeather, loadLook, manualTemperature]);

  // Persistência mínima no perfil: origem da localização, consentimento e
  // coordenadas arredondadas (~11 m de precisão) — só quando o usuário age.
  const saveProfile = useCallback(async (patch: Partial<UserProfile>) => {
    try {
      await api.put<UserProfile>('/users/me/profile', patch);
    } catch {
      // Melhor esforço: sem a gravação o app segue funcionando na sessão.
    }
  }, []);

  function useGeolocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationNotice('Este navegador não oferece geolocalização. Escolha uma cidade manualmente.');
      setManualOpen(true);
      return;
    }
    setGeolocating(true);
    setLocationNotice(null);
    // Permissão real do navegador: nada aqui contorna o prompt de localização.
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const latitude = Number(position.coords.latitude.toFixed(4));
        const longitude = Number(position.coords.longitude.toFixed(4));
        let label = 'Minha localização';
        try {
          const reverse = await api.get<{ city: string | null }>('/weather/reverse-geocode', {
            latitude,
            longitude,
          });
          if (reverse.city) label = reverse.city;
        } catch {
          // Sem nome da cidade: o rótulo "Minha localização" já diz a origem.
        }
        setGeolocating(false);
        setLocation({ latitude, longitude, label });
        void saveProfile({
          location_source: 'gps',
          geolocation_enabled: true,
          latitude,
          longitude,
          default_city: label === 'Minha localização' ? null : label,
        });
      },
      (geoError) => {
        // Negada, indisponível ou tempo esgotado: o app não é bloqueado —
        // a localização atual permanece e a cidade manual fica à disposição.
        setGeolocating(false);
        setLocationNotice(
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Permissão de localização negada. Escolha uma cidade manualmente — o app segue funcionando com a localização atual.'
            : 'Não foi possível obter sua localização agora. Escolha uma cidade manualmente.'
        );
        void saveProfile({ geolocation_enabled: false });
      },
      { timeout: 8000, enableHighAccuracy: false }
    );
  }

  async function searchCity() {
    const query = manualQuery.trim();
    if (query.length < 2) return;
    setSearching(true);
    setManualError(null);
    try {
      const result = await api.get<GeocodeResponse>('/weather/geocode', { q: query });
      setManualResults(result.results);
      if (result.results.length === 0) setManualError('Nenhuma cidade encontrada com esse nome.');
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Busca de cidades indisponível no momento.');
    } finally {
      setSearching(false);
    }
  }

  function pickCity(result: GeocodeResult) {
    const latitude = Number(result.latitude.toFixed(4));
    const longitude = Number(result.longitude.toFixed(4));
    setManualOpen(false);
    setManualResults([]);
    setManualQuery('');
    setLocationNotice(null);
    setLocation({ latitude, longitude, label: result.name, country: result.country ?? undefined });
    void saveProfile({
      location_source: 'manual',
      geolocation_enabled: false,
      latitude,
      longitude,
      default_city: result.name,
      default_country: result.country ?? 'Brasil',
    });
  }

  function lookSignature(recommendation: Recommendation): string {
    return recommendation.items.map((item) => item.garment_id).sort().join(',');
  }

  async function nextLook() {
    if (look.status !== 'ready' || !look.data) return;
    const options = [look.data.look, ...look.data.alternates];
    if (lookIndex + 1 < options.length) {
      setLookIndex(lookIndex + 1);
      return;
    }
    const shown = [...new Set([...seenLooks, ...options.map(lookSignature)])].slice(-15);
    setSeenLooks(shown);
    void loadLook(location, shown);
  }

  const stats = useMemo(() => {
    const byCategory = new Map<string, number>();
    garments.forEach((garment) => {
      byCategory.set(garment.category, (byCategory.get(garment.category) ?? 0) + 1);
    });
    return {
      total: garments.length,
      favorites: garments.filter((garment) => garment.is_favorite).length,
      topCategories: [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4),
      recent: [...garments]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 6),
    };
  }, [garments]);

  const current = weather.snapshot?.data.current;
  const nextHours = weather.snapshot?.data.hourly?.filter((hour) => !current?.observed_at || hour.time > current.observed_at).slice(0, 5) ?? [];
  const alerts = weatherAlerts && weather.status === 'ready' ? [
    nextHours.some((hour) => (hour.precipitation_probability ?? 0) >= 60) ? 'Possibilidade de chuva nas próximas horas.' : null,
    (current?.apparent_temperature ?? 20) >= 32 ? 'Sensação térmica alta. Considere peças leves.' : null,
    (current?.apparent_temperature ?? 20) <= 12 ? 'Sensação térmica baixa. Considere uma sobreposição.' : null,
  ].filter(Boolean) : [];

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-primary/70">Painel</p>
          <h1 className="mt-2 font-display text-3xl text-foreground sm:text-4xl">
            Seu closet, hoje
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Consulte a previsão e descubra o que vestir com as peças do seu guarda-roupa.
          </p>
        </div>
        <div className="flex gap-3">
          <Button asChild>
            <Link href="/app/wardrobe">
              <Shirt className="mr-2 h-4 w-4" />
              Cadastrar peça
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/app/stylist">
              <Sparkles className="mr-2 h-4 w-4" />
              Pedir look
            </Link>
          </Button>
        </div>
      </header>
      {alerts.length > 0 && (
        <section aria-label="Alertas do clima" className="rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3">
          <ul className="space-y-1 text-sm">
            {alerts.map((alert) => <li key={alert}>{alert}</li>)}
          </ul>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Peças cadastradas</CardDescription>
            <CardTitle className="font-display text-4xl">{loading ? '—' : stats.total}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Itens ativos, excluindo arquivados.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Favoritas</CardDescription>
            <CardTitle className="font-display text-4xl">{loading ? '—' : stats.favorites}</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/app/wardrobe?favorites=1" className="text-xs text-primary hover:underline">Ver peças favoritas</Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Categorias em uso</CardDescription>
            <CardTitle className="font-display text-4xl">
              {loading ? '—' : stats.topCategories.length}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {stats.topCategories.map(([category]) => categoryLabel(category)).join(' · ') || 'Nenhuma ainda'}
            </p>
          </CardContent>
        </Card>

        <Card className="bg-primary/5">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Cloud className="h-4 w-4" /> Clima agora
            </CardDescription>
            <CardTitle className="font-display text-4xl">
              {weather.status === 'ready' && current?.temperature != null
                ? `${Math.round(current.temperature)}°`
                : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {weather.status === 'ready' && current ? (
              <div className="space-y-1 text-xs text-muted-foreground">
                <p className="capitalize text-foreground">{current.condition_description}</p>
                {current.precipitation_probability != null && <p>{current.precipitation_probability}% de chance de chuva nesta hora</p>}
                {weather.snapshot?.data.stale && <p>Última previsão disponível. Atualização temporariamente indisponível.</p>}
                <p className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Thermometer className="h-3 w-3" /> sensação{' '}
                    {current.apparent_temperature != null
                      ? `${Math.round(current.apparent_temperature)}°`
                      : '—'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Droplets className="h-3 w-3" /> {current.humidity ?? '—'}%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Wind className="h-3 w-3" /> {current.wind_speed ?? '—'} km/h
                  </span>
                </p>
              </div>
            ) : weather.status === 'error' ? (
              <div className="space-y-2">
                <p className="text-xs text-destructive">{weather.message}</p>
                {location && <Button type="button" size="sm" variant="outline" onClick={async () => {
                  await loadWeather(location.latitude, location.longitude, location.label, location.country);
                  await loadLook(location);
                }}>Atualizar clima</Button>}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{location ? 'Consultando Open-Meteo…' : 'Escolha uma cidade ou use sua localização.'}</p>
            )}
            {((weather.status === 'error' || (!location && weather.status === 'idle')) || manualTemperature !== null) && (
              <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => {
                event.preventDefault();
                if (!temperatureInput.trim()) return;
                const value = Number(temperatureInput.replace(',', '.'));
                if (Number.isFinite(value) && value >= -60 && value <= 60) setManualTemperature(value);
              }}>
                <label className="grid gap-1 text-xs">
                  Temperatura para a sugestão (°C)
                  <input className="w-28 rounded-md border bg-background px-2 py-1" type="number"
                    min={-60} max={60} step="any" required value={temperatureInput}
                    onChange={event => setTemperatureInput(event.target.value)} />
                </label>
                <Button type="submit" size="sm" variant="outline">Usar temperatura</Button>
                {manualTemperature !== null && <Button type="button" size="sm" variant="ghost" onClick={() => {
                  setManualTemperature(null);
                  setTemperatureInput('');
                }}>Voltar ao clima automático</Button>}
              </form>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="Sugestão do dia">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" /> Vista-se de acordo com o seu dia
            </CardTitle>
            <CardDescription>
              {manualTemperature !== null
                ? `Peças do seu guarda-roupa para a temperatura informada de ${manualTemperature} °C.`
                : location ? `Peças do seu guarda-roupa para o clima de ${location.label}.`
                  : 'Escolha uma cidade ou informe a temperatura para adaptar a sugestão.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {look.status === 'loading' && (
              <p className="text-sm text-muted-foreground">Montando a sugestão com as suas peças…</p>
            )}
            {look.status === 'error' && (
              <div className="space-y-3">
                <p className="text-sm text-destructive">{look.message}</p>
                {look.message?.includes('Adicione peças') ? (
                  <Button size="sm" asChild>
                    <Link href="/app/wardrobe">Cadastrar primeira peça</Link>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void loadLook(location)
                    }
                  >
                    <RotateCcw className="mr-2 h-4 w-4" /> Tentar de novo
                  </Button>
                )}
              </div>
            )}
            {look.status === 'ready' && look.data && (
              <DailyLookContent
                data={look.data}
                index={lookIndex}
                garments={garments}
                onNext={() => void nextLook()}
              />
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-[2fr,1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Adicionadas recentemente</CardTitle>
              <CardDescription>As últimas peças registradas no seu closet.</CardDescription>
            </div>
            <Link
              href="/app/wardrobe"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Ver tudo <ArrowUpRight className="h-4 w-4" />
            </Link>
          </CardHeader>
          <CardContent>
            {error && <p className="text-sm text-destructive">{error}</p>}
            {!error && !loading && stats.recent.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Nenhuma peça cadastrada ainda. Comece adicionando uma camiseta ou um sapato — leva menos
                de um minuto.
              </p>
            )}
            <ul className="divide-y divide-border">
              {stats.recent.map((garment) => (
                <li key={garment.id} className="flex items-center gap-4 py-3">
                  <span
                    className="h-10 w-10 shrink-0 rounded-lg border border-border"
                    style={{ backgroundColor: colorHex(garment.primary_color) }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{garment.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {categoryLabel(garment.category)}
                      {garment.brand ? ` · ${garment.brand}` : ''}
                      {garment.primary_color ? ` · ${garment.primary_color}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    formalidade {garment.formality}/10
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card id="localizacao" className="scroll-mt-32">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MapPin className="h-4 w-4" /> Localização do clima
            </CardTitle>
            <CardDescription>
              Usado para cruzar temperatura e chuva com as peças disponíveis.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-foreground">{location?.label ?? 'Localização a definir'}</p>
            {nextHours.length > 0 && (
              <ul aria-label="Previsão para as próximas horas" className="grid grid-cols-3 gap-2 text-xs sm:grid-cols-5">
                {nextHours.map((hour) => (
                  <li key={hour.time} className="rounded-lg bg-muted p-2 text-center">
                    <span className="block font-medium">{hour.time.slice(11, 16)}</span>
                    <span>{hour.temperature == null ? '—' : Math.round(hour.temperature) + '°'}</span>
                    {hour.precipitation_probability != null && <span className="block text-muted-foreground">{hour.precipitation_probability}% chuva</span>}
                  </li>
                ))}
              </ul>
            )}
            {weather.snapshot?.data.daily?.length ? (
              <ul className="space-y-2 text-xs text-muted-foreground">
                {weather.snapshot.data.daily.slice(0, 4).map((day) => (
                  <li key={day.date} className="flex items-center justify-between">
                    <span>
                      {new Date(day.date + 'T12:00:00').toLocaleDateString('pt-BR', {
                        weekday: 'short',
                        day: '2-digit',
                        month: '2-digit',
                      })}
                    </span>
                    <span>
                      {Math.round(day.temperature_min)}° / {Math.round(day.temperature_max)}° ·{' '}
                      {day.precipitation_probability == null ? 'chuva —' : day.precipitation_probability + '% chuva'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={useGeolocation} disabled={geolocating}>
                  <LocateFixed className="mr-2 h-4 w-4" />
                  {geolocating ? 'Localizando…' : 'Usar minha localização'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setManualOpen((open) => !open)}>
                  <Search className="mr-2 h-4 w-4" />
                  Escolher cidade manualmente
                </Button>
              </div>
              {locationNotice && (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{locationNotice}</span>
                </p>
              )}
              {manualOpen && (
                <div className="space-y-2 rounded-lg border border-border p-3">
                  <div className="flex gap-2">
                    <input
                      value={manualQuery}
                      onChange={(event) => setManualQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void searchCity();
                      }}
                      placeholder="Nome da cidade"
                      aria-label="Nome da cidade"
                      className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
                    />
                    <Button
                      size="sm"
                      onClick={() => void searchCity()}
                      disabled={searching || manualQuery.trim().length < 2}
                    >
                      {searching ? 'Buscando…' : 'Buscar'}
                    </Button>
                  </div>
                  {manualError && <p className="text-xs text-destructive">{manualError}</p>}
                  {manualResults.length > 0 && (
                    <ul className="max-h-48 divide-y divide-border overflow-y-auto">
                      {manualResults.map((result) => (
                        <li key={`${result.latitude},${result.longitude}`}>
                          <button
                            type="button"
                            onClick={() => pickCity(result)}
                            className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm text-foreground hover:text-primary"
                          >
                            <span className="truncate">
                              {[result.name, result.admin1, result.country]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            {weather.snapshot?.from_cache && (
              <p className="text-xs text-muted-foreground">Resposta servida do cache da API.</p>
            )}
          </CardContent>
        </Card>

        <Card className="bg-primary/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <PersonStanding className="h-4 w-4" /> Seu avatar 3D
            </CardTitle>
            <CardDescription>
              Manequim gerado pelas suas medidas para ver o look no seu corpo.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Informe altura, peso e circunferências uma vez; o provador veste o manequim com as
              peças do seu guarda-roupa.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link href="/app/avatar">Editar medidas</Link>
              </Button>
              <Button size="sm" asChild>
                <Link href="/app/tryon">Abrir provador</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

/**
 * Look do dia: lista as peças reais escolhidas do acervo, com o clima
 * consultado, avisos honestos e as duas ações — experimentar no avatar e
 * pedir outras sugestões (que rotaciona peças já exibidas).
 */
function DailyLookContent({
  data,
  index,
  garments,
  onNext,
}: {
  data: DailyLook;
  index: number;
  garments: Garment[];
  onNext: () => void;
}) {
  const options = [data.look, ...data.alternates];
  const current = options[Math.min(index, options.length - 1)];

  return (
    <div className="space-y-4">
      {data.weather?.current && (
        <p className="text-xs text-muted-foreground">
          Clima consultado:{' '}
          {data.weather.current.temperature != null
            ? `${Math.round(data.weather.current.temperature)}° · `
            : ''}
          {data.weather.current.condition_description}
          {data.weather_from_cache ? ' · servido do cache da API' : ''}
        </p>
      )}

      <div>
        <p className="text-sm font-medium text-foreground">{current.name}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{current.reasoning}</p>
      </div>

      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {current.items.map((item) => {
          const garment = garments.find((candidate) => candidate.id === item.garment_id);
          const photo = mediaUrl(item.photo_url);
          return (
            <li key={item.garment_id} className="flex items-center gap-3 rounded-lg border border-border p-3">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-md border border-border object-cover" />
              ) : <span
                className="h-8 w-8 shrink-0 rounded-md border border-border"
                style={{ backgroundColor: colorHex(garment?.primary_color ?? '') }}
                aria-hidden="true"
              />}
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {garment?.name ?? 'Peça do seu acervo'}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {garment ? categoryLabel(garment.category) : item.reasoning}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      {current.warnings.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {current.warnings.map((warning) => (
            <li key={warning}>· {warning}</li>
          ))}
        </ul>
      )}

      {data.notes.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {data.notes.map((note) => (
            <li key={note} className="flex items-start gap-1.5">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" asChild>
          <Link href={`/app/tryon?items=${current.items.map((item) => item.garment_id).join(',')}`}>
            <Shirt className="mr-2 h-4 w-4" /> Experimentar no avatar
          </Link>
        </Button>
        <Button size="sm" variant="outline" onClick={onNext} disabled={data.exhausted}>
          Ver outras sugestões
        </Button>
        <span className="text-xs text-muted-foreground">
          {Math.min(index, options.length - 1) + 1} de {options.length}
        </span>
      </div>
    </div>
  );
}
