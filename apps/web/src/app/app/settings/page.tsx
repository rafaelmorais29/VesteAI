'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, KeyRound, MapPin, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { clearSession, fetchCurrentUser, type CurrentUser } from '@/lib/auth';
import type { UserProfile } from '@/lib/types';

const emptyPassword = { current_password: '', new_password: '', confirm_password: '' };

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [account, setAccount] = useState<CurrentUser | null>(null);
  const [password, setPassword] = useState(emptyPassword);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([api.get<UserProfile>('/users/me/profile'), fetchCurrentUser()]).then(([profile, user]) => {
      if (active) { setProfile(profile); setAccount(user); }
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : 'Não foi possível abrir as configurações.');
    });
    return () => { active = false; };
  }, [retry]);

  async function updateProfile(patch: Partial<UserProfile>, message: string) {
    if (pending || !profile) return;
    const previous = profile;
    setProfile({ ...profile, ...patch });
    setPending('profile');
    setError('');
    setNotice('');
    try {
      setProfile(await api.put<UserProfile>('/users/me/profile', patch));
      setNotice(message);
    } catch (err) {
      setProfile(previous);
      setError(err instanceof Error ? err.message : 'Não foi possível salvar as configurações.');
    } finally {
      setPending(null);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError('');
    setNotice('');
    if (password.new_password !== password.confirm_password) {
      setError('As novas senhas precisam ser iguais.');
      return;
    }
    setPending('password');
    try {
      await api.put('/auth/password', password);
      clearSession();
      router.replace('/auth/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível alterar a senha.');
      setPending(null);
    }
  }

  async function logoutEverywhere() {
    if (pending) return;
    setPending('logout');
    setError('');
    try {
      await api.post('/auth/logout');
      clearSession();
      router.replace('/auth/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível encerrar as sessões.');
      setPending(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="font-display text-4xl tracking-tight">Sua conta</h1>
        <p className="mt-2 text-sm text-muted-foreground">Perfil, privacidade e preferências do VesteAI.</p>
      </header>
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm text-primary">{notice}</p>}
      {!profile || !account ? (
        error ? <Button variant="outline" onClick={() => { setError(''); setRetry((attempt) => attempt + 1); }}>Tentar novamente</Button>
          : <p role="status" className="text-sm text-muted-foreground">Carregando sua conta…</p>
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><UserRound className="h-5 w-5" /> Perfil</CardTitle>
              <CardDescription>{account.email}</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                void updateProfile({ display_name: profile.display_name.trim() }, 'Nome atualizado.');
              }}>
                <Input label="Nome exibido" value={profile.display_name} required maxLength={50}
                  disabled={pending !== null} onChange={(event) => setProfile({ ...profile, display_name: event.target.value })} />
                <Button type="submit" size="sm" disabled={pending !== null || !profile.display_name.trim()}>Salvar perfil</Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" /> Privacidade</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 accent-primary" checked={profile.learn_from_feedback}
                  disabled={pending !== null}
                  onChange={(event) => void updateProfile({ learn_from_feedback: event.target.checked }, 'Preferência de aprendizado atualizada.')} />
                Usar minhas avaliações na escolha dos próximos looks
              </label>
              <div className="rounded-xl border p-3">
                <p className="flex items-center gap-2 font-medium"><MapPin className="h-4 w-4" /> Localização salva</p>
                <p className="my-2 text-muted-foreground">
                  {profile.default_city || (profile.latitude !== null ? 'Localização do dispositivo' : 'Escolha uma cidade quando precisar da previsão.')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild><Link href="/app#localizacao">Escolher localização</Link></Button>
                  {(profile.latitude !== null || profile.default_city) && <Button size="sm" variant="ghost"
                    disabled={pending !== null} onClick={() => void updateProfile({
                      latitude: null, longitude: null, default_city: null, location_source: null, geolocation_enabled: false,
                    }, 'Localização salva removida.')}>Limpar localização</Button>}
                </div>
              </div>
              <Link className="font-medium text-primary hover:underline" href="/app/avatar#rosto">Gerenciar retrato do avatar</Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bell className="h-5 w-5" /> Alertas</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 accent-primary" checked={profile.weather_alerts}
                  disabled={pending !== null}
                  onChange={(event) => void updateProfile({ weather_alerts: event.target.checked }, 'Preferência de alertas atualizada.')} />
                Mostrar alertas de chuva, calor e frio no painel Hoje
              </label>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" /> Senha e sessões</CardTitle>
              <CardDescription>Ao trocar a senha, entre novamente em seus dispositivos.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form className="space-y-3" onSubmit={updatePassword}>
                {([['current_password', 'Senha atual'], ['new_password', 'Nova senha'],
                  ['confirm_password', 'Confirmar nova senha']] as const).map(([key, label]) => (
                  <Input key={key} label={label} type="password" required minLength={8} maxLength={128}
                    autoComplete={key === 'current_password' ? 'current-password' : 'new-password'}
                    disabled={pending !== null} value={password[key]}
                    onChange={(event) => setPassword({ ...password, [key]: event.target.value })} />
                ))}
                <Button type="submit" size="sm" disabled={pending !== null}>Alterar senha</Button>
              </form>
              <Button size="sm" variant="outline" disabled={pending !== null} onClick={() => void logoutEverywhere()}>
                Sair de todos os dispositivos
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
