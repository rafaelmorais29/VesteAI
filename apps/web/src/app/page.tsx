import Link from 'next/link';
import {
  ArrowRight,
  Cloud,
  Heart,
  Layers,
  Ruler,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const FEATURES = [
  {
    icon: Layers,
    title: 'Guarda-roupa digital',
    description:
      'Cada peça com categoria, cor, tecido, estação, formalidade e ocasiões. Busca, filtro e prateleiras temáticas salvas no banco de dados.',
  },
  {
    icon: Ruler,
    title: 'Avatar com suas medidas',
    description:
      'Perfil corporal com altura, busto, cintura, quadril e ajustes de caimento — a base numérica do provador virtual.',
  },
  {
    icon: Cloud,
    title: 'Clima real na decisão',
    description:
      'Temperatura, sensação térmica, chuva e vento do seu momento, vindos da Open-Meteo, cruzados com o acervo disponível.',
  },
  {
    icon: Sparkles,
    title: 'Estilista por ocasião',
    description:
      'Descreva o compromisso em linguagem natural e receba combinações justificadas, com nota de encaixe para ocasião, clima e harmonia de cores.',
  },
  {
    icon: Wand2,
    title: 'Provador virtual 3D',
    description:
      'Manequim gerado pelas suas medidas e vestido com as peças do closet, com transparência sobre o método usado em cada camada.',
  },
  {
    icon: Heart,
    title: 'Memória de uso',
    description:
      'Histórico de recomendações, favoritos e contagem de usos para entender o que você realmente veste.',
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <span className="font-display text-xl tracking-tight text-foreground">VesteAI</span>
          <nav className="hidden items-center gap-8 text-sm text-muted-foreground md:flex">
            <a href="#recursos" className="transition-colors hover:text-foreground">
              Recursos
            </a>
            <a href="#transparencia" className="transition-colors hover:text-foreground">
              Transparência
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild>
              <Link href="/auth/login">Entrar</Link>
            </Button>
            <Button asChild>
              <Link href="/auth/register">Criar conta</Link>
            </Button>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 15% 20%, rgba(109,40,168,0.12) 0%, transparent 50%), radial-gradient(circle at 85% 70%, rgba(59,7,100,0.10) 0%, transparent 55%)',
          }}
        />
        <div className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className="max-w-3xl">
            <p className="text-xs uppercase tracking-[0.35em] text-primary/70">
              Guarda-roupa inteligente
            </p>
            <h1 className="mt-6 font-display text-4xl leading-[1.1] text-foreground sm:text-5xl lg:text-6xl">
              Menos “não tenho o que vestir”.
              <span className="block text-primary">Mais decisões certeiras.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              O VesteAI cataloga o que você tem, entende o clima e a ocasião, e propõe combinações
              usando apenas as suas peças — com justificativa técnica para cada escolha.
            </p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Button size="xl" asChild>
                <Link href="/auth/register">
                  Começar agora
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
              <Button size="xl" variant="outline" asChild>
                <Link href="/auth/login">Já tenho conta</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section id="recursos" className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="mb-10 max-w-2xl">
          <h2 className="font-display text-3xl text-foreground">O que já está funcionando</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Tudo abaixo é persistido no PostgreSQL/SQLite através da API e pode ser verificado em{' '}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">/docs</code>.
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title} className="h-full">
                <CardHeader>
                  <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <CardTitle className="font-display text-xl">{feature.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription className="leading-relaxed">
                    {feature.description}
                  </CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section id="transparencia" className="border-t border-border bg-secondary/40">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-[1fr,1.2fr]">
            <div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <h2 className="mt-5 font-display text-3xl text-foreground">
                O que é real e o que ainda não é
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Cadastre suas peças, combine looks para a ocasião e veja o resultado no seu avatar.
              </p>
            </div>
            <ul className="space-y-4 text-sm">
              <li className="rounded-xl border border-border bg-card px-5 py-4">
                <p className="font-medium text-foreground">Seu acervo em um só lugar</p>
                <p className="mt-1 text-muted-foreground">
                  Organize peças em coleções, guarde looks e retome suas conversas com o consultor.
                </p>
              </li>
              <li className="rounded-xl border border-border bg-card px-5 py-4">
                <p className="font-medium text-foreground">Clima</p>
                <p className="mt-1 text-muted-foreground">
                  Escolha sua cidade para ver a previsão do Open-Meteo e levar o clima em conta nas sugestões.
                </p>
              </li>
              <li className="rounded-xl border border-border bg-card px-5 py-4">
                <p className="font-medium text-foreground">IA de recomendação</p>
                <p className="mt-1 text-muted-foreground">
                  Conte qual é seu plano para receber sugestões com as peças cadastradas, alternativas e motivos para cada escolha.
                </p>
              </li>
              <li className="rounded-xl border border-border bg-card px-5 py-4">
                <p className="font-medium text-foreground">3D e provador virtual</p>
                <p className="mt-1 text-muted-foreground">
                  Ajuste as medidas do avatar, personalize o rosto com um retrato e gire o modelo para ver o look de vários ângulos.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>VesteAI · {new Date().getFullYear()}</span>
          <span>Ambiente local · métricas · interface em português (pt-BR)</span>
        </div>
      </footer>
    </main>
  );
}
