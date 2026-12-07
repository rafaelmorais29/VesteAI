'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Layers, LayoutDashboard, LogOut, PersonStanding, Shirt, Sparkles, UserRound } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { clearSession, fetchCurrentUser, getSession, type CurrentUser } from '@/lib/auth';

const NAV_ITEMS = [
  { href: '/app', label: 'Hoje', icon: LayoutDashboard },
  { href: '/app/wardrobe', label: 'Guarda-roupa', icon: Shirt },
  { href: '/app/shelves', label: 'Coleções', icon: Layers },
  { href: '/app/stylist', label: 'Consultor', icon: Sparkles },
  { href: '/app/avatar', label: 'Avatar', icon: UserRound },
  { href: '/app/tryon', label: 'Provador', icon: PersonStanding },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!getSession().accessToken) {
      router.replace('/auth/login');
      return;
    }

    let active = true;
    fetchCurrentUser()
      .then((current) => {
        if (active) setUser(current);
      })
      .catch((error: unknown) => {
        if (active && getSession().accessToken) {
          setSessionError(error instanceof Error && error.message !== 'Network Error'
            ? error.message
            : 'O VesteAI está sem conexão. Tente novamente.');
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [router, retry]);

  function signOut() {
    clearSession();
    router.replace('/auth/login');
  }

  if (checking || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        {sessionError ? (
          <div className="space-y-4 px-6 text-center">
            <p role="alert" className="text-sm text-muted-foreground">{sessionError}</p>
            <Button onClick={() => {
              setSessionError(null);
              setChecking(true);
              setRetry((attempt) => attempt + 1);
            }}>Tentar novamente</Button>
            <Button variant="outline" className="ml-2" onClick={signOut}>Voltar ao login</Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">Carregando seu closet…</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-8">
            <Link href="/app" className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary font-display text-sm text-primary-foreground shadow-sm shadow-primary/30">
                V
              </span>
              <span className="font-display text-xl tracking-tight text-foreground">VesteAI</span>
            </Link>
            <nav aria-label="Menu principal" className="hidden items-center gap-1 lg:flex">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
                      active
                        ? 'bg-primary/10 font-medium text-primary'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <Link href="/app/settings" aria-label="Configurações da conta" title="Configurações da conta"
              aria-current={pathname === '/app/settings' ? 'page' : undefined}
              className="flex items-center gap-2 rounded-lg border border-input px-3 py-2 text-sm text-muted-foreground hover:bg-accent">
              <UserRound className="h-4 w-4" />
              <span className="hidden sm:inline">Conta</span>
            </Link>
            <button
              type="button"
              onClick={signOut}
              aria-label="Sair"
              className="flex items-center gap-2 rounded-lg border border-input bg-background/70 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>

        <nav aria-label="Menu principal" className="flex items-center gap-1 overflow-x-auto border-t border-border/60 px-4 py-2 lg:hidden">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm',
                  active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground'
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl grow px-4 py-8 sm:px-6">{children}</main>
      <footer className="flex items-center justify-center gap-1.5 border-t border-border/60 px-4 py-4 text-xs text-muted-foreground">
        <span>Desenvolvido por:</span>
        <span className="relative block h-[1em] w-[1.6em] shrink-0 overflow-hidden rounded-sm">
          <Image
            src="/lemos-code.png"
            alt="Lemos Code"
            width={1408}
            height={768}
            sizes="45px"
            className="absolute -left-[1.055em] -top-[0.49em] h-auto w-[3.715em] max-w-none"
          />
        </span>
      </footer>
    </div>
  );
}
