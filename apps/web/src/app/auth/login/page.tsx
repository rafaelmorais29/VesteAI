'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Mail, Lock } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { login } from '@/lib/auth';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await login(email, password);
      router.replace('verification_required' in result ? '/auth/verify' : '/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível entrar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-graphite p-12 text-white lg:flex">
        <div
          className="absolute inset-0 opacity-70"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, #6d28a8 0%, transparent 55%), radial-gradient(circle at 80% 70%, #3b0764 0%, transparent 60%), linear-gradient(160deg, #1e1e1e 0%, #2a2233 100%)',
          }}
        />
        <div className="relative z-10">
          <Link href="/" className="font-display text-2xl tracking-tight">
            VesteAI
          </Link>
        </div>
        <div className="relative z-10 max-w-md">
          <p className="mb-4 text-xs uppercase tracking-[0.3em] text-white/50">Alfaiataria digital</p>
          <h2 className="font-display text-4xl leading-tight">
            Seu guarda-roupa, agora com memória e inteligência.
          </h2>
          <p className="mt-6 text-sm leading-relaxed text-white/70">
            Registre cada peça, monte prateleiras, consulte o clima do dia e receba combinações
            coerentes com a ocasião — sem planilhas, sem achismo.
          </p>
        </div>
        <div className="relative z-10 flex gap-8 text-xs text-white/50">
          <span>Peças catalogadas</span>
          <span>Combinações sugeridas</span>
          <span>Provador 3D</span>
        </div>
      </section>

      <section className="flex items-center justify-center bg-background px-6 py-16">
        <div className="w-full max-w-sm">
          <div className="mb-10">
            <Link href="/" className="mb-8 inline-block font-display text-xl text-foreground lg:hidden">
              VesteAI
            </Link>
            <h1 className="font-display text-3xl text-foreground">Entrar</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Acesse seu closet digital e continue de onde parou.
            </p>
          </div>

          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-[38px] h-4 w-4 text-muted-foreground" />
              <Input
                label="E-mail"
                type="email"
                autoComplete="email"
                required
                className="pl-9"
                placeholder="voce@exemplo.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-[38px] h-4 w-4 text-muted-foreground" />
              <Input
                label="Senha"
                type="password"
                autoComplete="current-password"
                required
                minLength={8}
                className="pl-9"
                placeholder="••••••••"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Entrar
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </form>

          <p className="mt-8 text-center text-sm text-muted-foreground">
            Ainda não tem conta?{' '}
            <Link href="/auth/register" className="font-medium text-primary hover:underline">
              Criar conta
            </Link>
          </p>

          <p className="mt-4 text-center text-sm">
            <Link href="/auth/recover" className="font-medium text-primary hover:underline">Esqueci minha senha</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
