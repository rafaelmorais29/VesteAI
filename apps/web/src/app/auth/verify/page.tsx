'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { confirmEmail } from '@/lib/auth';

export default function VerifyEmailPage() {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function readLink() {
      const key = new URLSearchParams(window.location.hash.slice(1)).get('token');
      if (!key) return;
      setToken(key);
      setError('');
      setConfirmed(false);
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    readLink();
    window.addEventListener('hashchange', readLink);
    return () => window.removeEventListener('hashchange', readLink);
  }, []);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await confirmEmail(token, password);
      setPassword('');
      setConfirmed(true);
      setToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao confirmar o e-mail.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="font-display text-3xl">{confirmed ? 'E-mail confirmado' : 'Confirme seu e-mail'}</h1>
      {!token && !confirmed && <p className="text-sm text-muted-foreground">
        Abra o link que enviamos ao seu e-mail. Para solicitar outro link, tente entrar com sua senha novamente.
      </p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {token && <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void confirm(); }}>
        <label htmlFor="verify-password" className="text-sm">Senha da sua conta</label>
        <Input id="verify-password" type="password" autoComplete="current-password" required
          minLength={8} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
        <Button type="submit" loading={busy}>Confirmar e-mail</Button>
        <Link href="/auth/recover" className="text-sm text-primary hover:underline">Esqueci minha senha</Link>
      </form>}
      <Link href="/auth/login" className="text-sm font-medium text-primary hover:underline">Ir para o login</Link>
    </main>
  );
}
