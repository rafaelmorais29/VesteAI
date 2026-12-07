# VesteAI - Guarda-Roupa Inteligente com Provador Virtual 3D

Aplicação completa de moda com guarda-roupa digital, avatar 3D personalizável, provador virtual e recomendações inteligentes baseadas em IA.

## 🚀 Stack Tecnológica

### Frontend
- **Next.js 14** (App Router, TypeScript strict)
- **React 18** + **Tailwind CSS**
- **shadcn/ui** + **Radix UI** (componentes acessíveis)
- **React Three Fiber** + **Three.js** + **Drei** (3D)
- **Zustand** (estado global)
- **React Hook Form** + **Zod** (formulários e validação)
- **Motion** (animações)

### Backend
- **FastAPI** (Python 3.12+)
- **SQLAlchemy 2.0** + **Alembic** (ORM e migrações)
- **Pydantic v2** (validação)
- **PostgreSQL** em produção e **SQLite** para desenvolvimento local
- **JWT** para autenticação e armazenamento local persistente para fotos
- **OpenAI** para consulta e classificação visual quando configurada

### Infraestrutura
- **Monorepo** com npm workspaces
- **Docker** para desenvolvimento e produção
- **TypeScript** compartilhado entre frontend e backend

## 📁 Estrutura do Projeto

```
VestAI/
├── apps/
│   ├── web/                 # Next.js Frontend
│   │   ├── src/
│   │   │   ├── app/         # App Router pages
│   │   │   ├── components/  # React components
│   │   │   ├── lib/         # Utilities, API client
│   │   │   ├── hooks/       # Custom hooks
│   │   │   ├── types/       # TypeScript types
│   │   │   └── styles/      # Global styles
│   │   └── package.json
│   └── api/                 # FastAPI Backend
│   │   ├── src/
│   │   │   ├── api/         # API routes
│   │   │   ├── core/        # Config, security
│   │   │   ├── models/      # SQLAlchemy models
│   │   │   ├── schemas/     # Pydantic schemas
│   │   │   ├── services/    # Business logic
│   │   │   ├── db/          # Database session
│   │   │   ├── tasks/       # Celery tasks
│   │   │   └── utils/       # Utilities
│   │   ├── alembic/         # Migrations
│       ├── package.json
│       └── assets/          # Modelo de análise facial local
├── packages/
│   └── shared/              # Shared types & schemas
│       └── src/
│           └── schemas/     # Zod schemas
├── supabase/config.toml     # Configuração opcional do Supabase CLI
├── docs/                    # Documentation
├── package.json             # Root workspace
├── tsconfig.json            # Root TypeScript config
└── .env.example             # Environment template
```

## 🛠️ Pré-requisitos

- **Node.js 20+** e **npm 10+**
- **Python 3.12+** e **pip**
- **Docker** e **Docker Compose** (opcional)
- Chave de API da **OpenAI** (opcional para o consultor e a classificação visual com modelo)

## 📦 Instalação

### 1. Clone e instale dependências

```bash
# Instalar dependências do frontend
npm ci --prefix apps/web

# Instalar dependências do backend (Python)
cd apps/api
python -m venv venv
source venv/bin/activate  # Linux/Mac
# ou venv\Scripts\activate  # Windows
pip install -r requirements.txt  # ou use pip install -e .
cd ../..
```

### 2. Configure variáveis de ambiente

```bash
cp .env.example apps/api/.env
# Edite apps/api/.env com as configurações da API.
# Ao usar Docker Compose, coloque as variáveis também no .env da raiz.
```

### 3. Prepare o banco

Para desenvolvimento local, `DATABASE_URL=sqlite+aiosqlite:///./vesteai.db` cria e atualiza o esquema no primeiro início. Para PostgreSQL, aplique as migrações com `alembic upgrade head` a partir de `apps/api` antes de iniciar a API. O Docker Compose aplica esse comando automaticamente.

### 4. Inicie os serviços de desenvolvimento

```bash
# Terminal 1: Frontend
npm run dev:web

# Terminal 2: Backend
npm run dev:api

```

## 🔧 Variáveis de Ambiente Obrigatórias

| Variável | Descrição | Obrigatória |
|----------|-----------|-------------|
| `NEXT_PUBLIC_API_URL` | URL pública opcional para acesso direto do navegador. Vazio usa o mesmo endereço do frontend | Apenas se necessário |
| `API_INTERNAL_URL` | Endereço usado pelo servidor Next.js para encaminhar API e mídia. Defina antes do build. Padrão local `http://127.0.0.1:8000` | Quando o backend rodar em outro endereço |
| `POSTGRES_PASSWORD` | Senha do banco provisionado pelo Docker Compose | No Docker Compose |
| `DATABASE_URL` | Conexão SQLite para desenvolvimento local ou PostgreSQL para implantação | Sim |
| `SECRET_KEY` | Secret para JWT (32+ chars) | Sim |
| `REDIS_URL` | Redis para o worker assíncrono | Quando usar o worker |

### Consultor e análise de fotos

- Para habilitar a conversa com modelo e a classificação visual, configure `DEFAULT_AI_PROVIDER=openai`, `OPENAI_API_KEY` e `OPENAI_MODEL` no ambiente da API. O padrão é `gpt-4o`, que aceita texto e imagem. O campo de chave é privado. [Referência da API da OpenAI](https://developers.openai.com/api/reference/resources/chat)
- O consultor envia o pedido, as preferências, os metadados do acervo e a previsão disponível. Os IDs retornados são validados contra as peças ativas do usuário. Na ausência de uma resposta válida do provedor, o consultor mostra o resultado do mecanismo local. A classificação por foto envia uma prévia otimizada somente quando o usuário escolhe essa ação.
- Selecione um look para continuar a conversa, escolha uma substituição ou peça outra combinação. O histórico é vinculado à conta no banco. O horário e a duração do compromisso podem ser informados no formulário.

### Clima

GPS e busca manual de cidade estão na página Hoje. O backend usa cache por coordenadas e consulta a previsão horária do compromisso quando disponível. O endpoint público do Open-Meteo cobre o desenvolvimento e o uso não comercial. Para uso comercial, configure `OPEN_METEO_BASE_URL` com `https://customer-api.open-meteo.com/v1` e informe `OPEN_METEO_API_KEY` na API. [Documentação da previsão](https://open-meteo.com/en/docs) [Termos do Open-Meteo](https://open-meteo.com/en/terms)

### Fotos e provador

- O cadastro aceita JPG, PNG, WebP e HEIC. A API guarda os bytes originais e produz versões otimizadas para a galeria, um recorte em fundos compatíveis e um atlas das vistas para o provador. O download do original exige autenticação e está nos detalhes da peça. Cadastros anteriores podem ter apenas a versão otimizada.
- O avatar paramétrico usa medidas corporais, tipo de corpo, tom de pele e foto facial opcional. O provador usa malhas por categoria, com ajuste de medidas reais quando informadas. É possível girar o personagem e combinar acessórios de tipos diferentes.
- O editor dispõe de silhuetas feminina, masculina e neutra, com cinco biotipos e medidas ajustáveis. A migração PostgreSQL 006 preserva o perfil neutro dos avatares antigos.
- Para personalizar o rosto, capture ou escolha um retrato de frente e selecione **Adaptar rosto e tom de pele**. A API estima o tom de pele e mede os traços faciais com o MediaPipe. O avatar usa essas medidas para ajustar a geometria 3D e aplica o tom ao corpo todo. **Usar foto salva** reaproveita o retrato já cadastrado. Só o dono do avatar pode acessar o retrato original.
- A análise roda na própria API usando o [modelo oficial MediaPipe Face Landmarker v1](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker#models), incluído em `apps/api/assets/face_landmarker.task`.
- O cabelo usa o modelo local [MediaPipe Selfie Multiclass](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter#multi-class_selfie_segmentation_model). O arquivo `apps/api/assets/selfie_multiclass.tflite` corresponde à versão float32/1, SHA-256 `c6748b1253a99067ef71f7e26ca71096cd449baea8f101900ea23016507e0e0`. A segmentação usa o retrato no backend. A nuca é estimada a partir da vista frontal.
- A geometria usa 468 pontos detectados. `face-triangles.json` contém os índices dos triângulos extraídos da [malha canônica do MediaPipe](https://github.com/google-ai-edge/mediapipe/blob/v0.10.32/mediapipe/modules/face_geometry/data/canonical_face_model.obj), distribuída sob a licença Apache 2.0. O tom estimado pode ser ajustado no seletor de cor do avatar.
- O editor permite escolher cabelo, cor dos olhos e cor do cabelo. O provador usa a mesma aparência salva. No cadastro de roupas, a câmera mostra a prévia do ângulo selecionado. **Tipo de manga** permite confirmar a leitura automática de uma peça estendida ou escolher o tipo manualmente. **Reprocessar** reaplica a leitura em uma foto antiga.
- Vistas fotografadas fornecem as texturas. Regiões sem foto usam uma cor medida. O caimento é aproximado pela geometria e pelas medidas. Reconstrução 3D escaneada, simulação física de tecido e recorte de fundos complexos permanecem fora deste fluxo.
- Configure `UPLOAD_DIR` em um disco persistente acessível pela API. Em produção, preserve esse volume junto com os backups do banco. As versões otimizadas seguem a rota de mídia já usada pelo app. O servidor de arquivos deve manter o diretório `.originals` restrito à API de download autenticada.

## 🧪 Testes

```bash
# Frontend
npm --prefix apps/web test -- --runInBand

# Backend
cd apps/api && pytest
cd ../..

# Todos
npm run test
```

## 🏗️ Build de Produção

```bash
# Build frontend
npm run build:web

# Build das imagens de entrega
docker compose build
```

## 🐳 Docker (Produção)

```bash
# Configure SECRET_KEY e POSTGRES_PASSWORD no .env da raiz
docker compose up -d --build

# Ver logs
docker compose logs -f
```

## 📚 Documentação

- [Arquitetura e decisões (ADRs)](docs/architecture.md)
- [Deploy](docs/deployment.md)

## 🎯 Funcionalidades Implementadas

### Fase 1 - Fundação ✅
- [x] Monorepo configurado
- [x] Next.js + FastAPI rodando
- [x] SQLite local e caminho de implantação com PostgreSQL
- [x] Autenticação (registro, login, JWT)
- [x] Migrações de banco
- [x] Componentes UI base

### Fase 2 - Sistema Visual ✅
- [x] Design tokens (cores, tipografia, espaçamento)
- [x] Layout responsivo
- [x] Navegação principal
- [x] Componentes: Button, Input, Card, Label, Separator

### Fase 3 - Auth & Banco ✅
- [x] Registro/Login/Logout
- [x] Perfis de usuário
- [x] Consultas vinculadas à conta autenticada
- [x] Upload de arquivos

### Fase 4 - Guarda-roupa, looks e avatar ✅
- [x] Guarda-roupa (CRUD peças, categorias, prateleiras)
- [x] Prateleiras e organização
- [x] Consultor com histórico, preferências, clima, fotos do acervo e revisão de looks
- [x] Clima real via Open-Meteo
- [x] Avatar 3D paramétrico a partir das medidas (altura, peso, ombros, tórax, cintura, quadril, braço, perna, bíceps, coxa, pescoço, tom de pele)
- [x] Provador virtual: peças do guarda-roupa renderizadas sobre o avatar
- [x] Atalho do estilista para experimentar o look no avatar (`/app/tryon?items=...`)

### Limitações conhecidas 🚧
- [ ] Reconstrução 3D a partir de fotos / body scan (hoje o avatar é gerado por medidas, não por escaneamento)
- [ ] Simulação física de tecido
- [ ] PWA instalável e cache offline
- [ ] Cobertura de testes de integração/E2E

## 🤝 Contribuindo

1. Fork o projeto
2. Crie uma branch (`git checkout -b feature/nova-funcionalidade`)
3. Commit suas mudanças (`git commit -m 'feat: nova funcionalidade'`)
4. Push para a branch (`git push origin feature/nova-funcionalidade`)
5. Abra um Pull Request

## 📝 Licença

Este projeto está sob a licença MIT. Veja [LICENSE](LICENSE) para detalhes.

## 📞 Suporte

- **Issues**: [GitHub Issues](https://github.com/seu-usuario/vesteai/issues)
- **Discussões**: [GitHub Discussions](https://github.com/seu-usuario/vesteai/discussions)
- **Email**: suporte@vesteai.com

---

**VesteAI** - Transformando seu guarda-roupa em uma experiência digital inteligente 👗🤖
