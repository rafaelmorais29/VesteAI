'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { clearSession, recoverPassword } from '@/lib/auth';

export default function RecoverPage() {
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState<'loading' | 'available' | 'unavailable' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const examinedLink = useRef(false);

  useEffect(() => {
    function openLink() {
      const input = new URLSearchParams(window.location.hash.slice(1)).get('token');
      if (!input) return false;
      setToken(input);
      setMessage('');
      setError('');
      window.history.replaceState(window.history.state, '', window.location.pathname);
      setState('available');
      return true;
    }
    window.addEventListener('hashchange', openLink);
    if (!examinedLink.current) {
      examinedLink.current = true;
      if (!openLink()) {
        void api.get<{ available: boolean }>('/auth/recovery')
          .then((result) => setState(result.available ? 'available' : 'unavailable'))
          .catch(() => setState('error'));
      }
    }
    return () => window.removeEventListener('hashchange', openLink);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (token && password !== confirm) {
      setError('As senhas precisam ser iguais.');
      return;
    }
    setBusy(true);
    try {
      setMessage(await recoverPassword(token ? { token, new_password: password } : { email: email.trim() }));
      if (token) clearSession();
    } catch (err) {
      setError(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'Falha na conexão. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-br from-accent/50 via-background to-background p-5">
      <section className="w-full max-w-md rounded-3xl border bg-card p-7 shadow-sm sm:p-9">
        <Link href="/" className="font-display text-xl">VesteAI</Link>
        <KeyRound className="mt-8 h-6 w-6 text-primary" />
        <h1 className="mt-3 font-display text-3xl">{token ? 'Crie uma nova senha' : 'Recuperar senha'}</h1>
        {state === 'loading' && <p role="status" className="mt-5 text-sm">Verificando recuperação…</p>}
        {state === 'unavailable' && <p className="mt-5 text-sm text-muted-foreground">A recuperação por e-mail está indisponível neste ambiente.</p>}
        {state === 'error' && <p role="alert" className="mt-5 text-sm text-destructive">Não foi possível conectar ao VesteAI. Recarregue a página para tentar novamente.</p>}
        {message && <p role="status" className="mt-5 rounded-xl bg-accent p-3 text-sm">{message}</p>}
        {state === 'available' && !message && (
          <form onSubmit={submit} className="mt-5 space-y-4">
            {token ? <>
              <Input label="Nova senha" type="password" value={password} onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password" required minLength={8} maxLength={128} disabled={busy} />
              <Input label="Confirmar nova senha" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password" required minLength={8} maxLength={128} disabled={busy} />
            </> : <Input label="E-mail" type="email" required autoComplete="email" disabled={busy}
              value={email} onChange={(event) => setEmail(event.target.value)} />}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button className="w-full" type="submit" loading={busy}>{token ? 'Salvar nova senha' : 'Enviar link de recuperação'}</Button>
            {token && error && <Button type="button" variant="ghost" onClick={() => window.location.assign('/auth/recover')}>Solicitar outro link</Button>}
          </form>
        )}
        <Link href="/auth/login" className="mt-6 inline-flex text-sm font-medium text-primary hover:underline">Voltar para entrar</Link>
      </section>
    </main>
  );
}
