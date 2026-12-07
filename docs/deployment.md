# Entrega e publicação do VesteAI

## Do desenvolvimento ao lançamento

1. **Defina a primeira entrega.** Publique a versão web em um endereço próprio. Separe um ambiente de teste com uma URL como `beta.seudominio.com.br`. Use contas e imagens de demonstração e mantenha os convites restritos durante a validação.
2. **Separe o código dos dados.** Prepare uma cópia versionada do código em um repositório privado. Inclua os modelos em `apps/api/assets` e os arquivos públicos em `apps/web/public`. Exclua arquivos `.env`, bancos SQLite, uploads, fotos de teste pessoais, `.venv`, `node_modules` e builds locais. Comece a produção com um PostgreSQL vazio. Se for preciso levar dados do SQLite, planeje uma importação explícita e valide também a cópia das mídias.
3. **Prepare a infraestrutura.** No caminho abaixo, um servidor Linux roda Docker Compose e Caddy. Aponte o registro DNS `A` do subdomínio para o IPv4 do servidor. Se o servidor tiver IPv6 configurado, publique também o registro `AAAA`. Libere portas 80 e 443 para o proxy e restrinja o acesso administrativo por SSH.
4. **Configure o e-mail transacional.** Autorize o domínio remetente no provedor SMTP usando os registros DNS que ele indicar. Teste a entrega para uma caixa de entrada real, tanto para cadastro quanto para recuperação de senha.
5. **Proteja as contas e os dados.** Prepare o aviso de privacidade, o canal de contato para solicitações dos usuários e o procedimento de exclusão. Inclua as fotos, as medidas do avatar e o uso de localização. Revise o compartilhamento com os serviços externos habilitados e valide o isolamento das imagens com duas contas distintas. As prévias ainda acessíveis por URL precisam de uma decisão de produto e privacidade antes da abertura para usuários reais.
6. **Valide e lance.** Execute a conferência abaixo no endereço HTTPS. Teste em Android e iPhone, confira a recuperação de um backup em um ambiente separado e registre qual versão foi aprovada. Abra primeiro para um grupo pequeno. Monitore erros de cadastro, falhas no provador e entrega de e-mail durante a beta. Só amplie o lançamento após resolver os bloqueios observados.

### HTTPS no servidor

O Compose do projeto vincula o frontend à porta `127.0.0.1:3000` do servidor. Configure o Caddy no próprio servidor com o domínio real e encaminhe para esse endereço. O Next.js encaminha `/api` e `/media` ao backend.

```caddyfile
beta.seudominio.com.br {
    reverse_proxy 127.0.0.1:3000
}
```

Depois de preencher as variáveis de implantação e configurar o proxy, valide o Compose, suba os serviços e confira a API pelo domínio público.

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS https://beta.seudominio.com.br/api/v1/capabilities
```

Mantenha cópias do PostgreSQL, do volume de uploads e da configuração de produção. Guarde os segredos fora do repositório e em local protegido. Em atualizações, registre o backup e confirme quais migrações permitem voltar à versão anterior.

## Demonstração local

O frontend roda em `http://localhost:3000` e encaminha as requisições ao backend em `http://127.0.0.1:8000`. No ambiente de desenvolvimento, a aplicação aceita SQLite persistente. As fotos ficam no diretório `UPLOAD_DIR`, que por padrão é `apps/api/uploads`.

1. Instale as dependências e copie o modelo de configuração `.env.example` para `apps/api/.env`.
2. Gere um `SECRET_KEY` próprio. No desenvolvimento, mantenha `DATABASE_URL=sqlite+aiosqlite:///./vesteai.db`.
3. Inicie `npm run dev:web` e `npm run dev:api` em terminais separados, com o ambiente Python ativo no segundo.
4. Use `npm test` para rodar as suítes do frontend e da API.

## Implantação com Docker Compose

1. Copie `.env.example` para `.env` na raiz.
2. Configure `POSTGRES_PASSWORD` com uma senha própria compatível com URL e `SECRET_KEY` com pelo menos 32 caracteres. `openssl rand -hex 32` gera um valor apropriado para cada campo.
3. Em uma atualização, preserve a senha existente e faça backup do PostgreSQL e das fotos. A migração 007 converte listas para JSONB e preserva os elementos. A 008 adiciona as preferências de cabelo e olhos. A 009 adiciona preferências do perfil e revogação de sessão.
4. Configure `PUBLIC_APP_URL` com a origem HTTPS e `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD` e `SMTP_SECURITY=starttls` ou `ssl` para o cadastro. O remetente deve ser autorizado pelo provedor. Em produção, novos cadastros e contas sem confirmação dependem desse envio.
5. Execute `docker compose up -d --build`. A API aplica `alembic upgrade head` antes de atender. O frontend usa o endereço interno da API e responde na porta 3000 do próprio servidor.
6. Em um servidor, configure um proxy HTTPS para o frontend. Esse endereço atende também `/api` e `/media`. HTTPS permite câmera e geolocalização fora de localhost. O PostgreSQL e a API permanecem na rede interna do Compose.

Os volumes `postgres_data` e `api_uploads` persistem contas, preferências, conversas, looks e fotos. Para migrar uma instalação, transfira o banco e as mídias como um conjunto e verifique os vínculos entre os registros e os arquivos. O Compose usa PostgreSQL 15. Para usar um PostgreSQL gerenciado, configure a conexão `DATABASE_URL` no serviço da API e execute Alembic antes do primeiro início e de cada atualização.

## Serviços opcionais

| Serviço | Configuração |
| --- | --- |
| Consultor com modelo e classificação visual de roupas | `DEFAULT_AI_PROVIDER=openai`, `OPENAI_API_KEY` e `OPENAI_MODEL` no ambiente da API. Sem uma chave, o consultor usa regras sobre as peças reais cadastradas e o cadastro manual continua disponível. |
| Meteorologia e busca comercial de cidades | `OPEN_METEO_BASE_URL=https://customer-api.open-meteo.com/v1` e `OPEN_METEO_API_KEY` na API. Com a chave, a busca usa automaticamente o endereço comercial de geocodificação. |
| Banco Supabase gerenciado | Use a conexão PostgreSQL em `DATABASE_URL`. O núcleo do VesteAI usa autenticação própria e armazena as imagens no volume configurado. |

## Conferência após a implantação

- Crie uma conta de teste, abra o link recebido, confirme com a senha cadastrada e entre. Confira a sessão após recarregar.
- Cadastre uma peça com fotos de frente e de costas e verifique o download original.
- Crie um avatar, abra o provador, salve e favorite um look, compare-o com a composição atual e baixe o PNG.
- Busque uma cidade, abra a previsão e peça ao consultor um look com o acervo de teste.
- Teste o envio e a entrega de um e-mail de recuperação no provedor de produção. Após redefinir a senha, confira se o link e as sessões anteriores expiram.
- Confira em um dispositivo móvel o upload, a câmera, a rotação do avatar e o acesso ao GPS pelo endereço HTTPS.

## Limites técnicos

- O rosto usa geometria ajustada por pontos faciais e um material privado alinhado ao retrato. Em perfis antigos, a opção **Usar foto salva** permite recalcular o material. O provador usa a silhueta de blusas e camisas para ajustar comprimento, manga, cintura, barra e abertura da gola quando o recorte permite. Só regiões de tecido identificadas entram no material. O caimento é aproximado e uma foto sem escala não fornece medidas físicas.
- Fotografe a peça inteira, aberta, de frente e sobre um fundo liso contrastante. Se o recorte não for confiável, o provador usa a modelagem da categoria e a cor cadastrada. A foto original permanece disponível. Em instalações existentes, use **Atualizar modelo no provador** nos detalhes das peças antigas para aproveitar as fotos já salvas.
- Originais e retratos exigem autenticação. As prévias otimizadas em `/media` são acessíveis a quem tiver o endereço. Antes de disponibilizar a aplicação em larga escala, valide o controle de acesso das prévias, as políticas de retenção, os limites de requisição e o desempenho sob carga.
- A geração assíncrona de trabalhos requer um worker. O provador atual renderiza no navegador e o tratamento da foto é feito durante o cadastro.
