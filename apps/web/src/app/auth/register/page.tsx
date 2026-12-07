'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { register } from '@/lib/auth';

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('As senhas não coincidem.');
      return;
    }

    setLoading(true);
    try {
      const result = await register({ email, password, full_name: fullName });
      router.replace('verification_required' in result ? '/auth/verify' : '/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a conta.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="flex items-center justify-center bg-background px-6 py-16">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 inline-block font-display text-xl text-foreground">
            VesteAI
          </Link>
          <div className="mb-10">
            <h1 className="font-display text-3xl text-foreground">Criar conta</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Comece pelo essencial: seu nome e um acesso seguro.
            </p>
          </div>

          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <Input
              label="Nome completo"
              autoComplete="name"
              required
              placeholder="Como quer ser chamada(o)"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
            <Input
              label="E-mail"
              type="email"
              autoComplete="email"
              required
              placeholder="voce@exemplo.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Input
              label="Senha"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              hint="Mínimo de 8 caracteres."
              placeholder="••••••••"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <Input
              label="Confirmar senha"
              type="password"
              autoComplete="new-password"
              required
              placeholder="••••••••"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />

            {error && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Criar conta
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </form>

          <p className="mt-8 text-center text-sm text-muted-foreground">
            Já tem conta?{' '}
            <Link href="/auth/login" className="font-medium text-primary hover:underline">
              Entrar
            </Link>
          </p>
        </div>
      </section>

      <section className="relative hidden overflow-hidden bg-ivory lg:block">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 70% 25%, rgba(109,40,168,0.18) 0%, transparent 55%), linear-gradient(200deg, #fdfbf7 0%, #f3e8ff 100%)',
          }}
        />
        <div className="relative z-10 flex h-full flex-col justify-end p-12">
          <div className="max-w-md">
            <p className="mb-4 text-xs uppercase tracking-[0.3em] text-primary/70">
              Próximos passos
            </p>
            <h2 className="font-display text-4xl leading-tight text-foreground">
              Depois do cadastro, o closet começa a tomar forma.
            </h2>
            <ul className="mt-8 space-y-4 text-sm text-muted-foreground">
              <li className="border-l border-primary/30 pl-4">
                Cadastre suas peças com cor, tecido, estação e formalidade.
              </li>
              <li className="border-l border-primary/30 pl-4">
                Organize prateleiras por tema: trabalho, fim de semana, viagem.
              </li>
              <li className="border-l border-primary/30 pl-4">
                Peça uma recomendação usando o clima real da sua cidade.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
