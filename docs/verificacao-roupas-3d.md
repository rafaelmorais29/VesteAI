# Verificação — Correção do Sistema de Roupas 3D

Data da validação: 23/10/2026. Suítes executadas: **pytest 48/48**, **TypeScript `tsc` limpo**,
validação visual por captura (CDP headless, Chrome real) em frente/costas/esquerda/direita/3-4
com fotos reais de produto.

As causas registradas antes das alterações estão em `docs/auditoria-roupas-3d.md` (C1–C8).

## O que foi alterado (resumo por módulo)

- **`apps/web/src/components/avatar/body-profile.ts`** (novo): seções corporais canônicas
  (torso, braço, perna, pé) — única fonte da forma; corpo e roupas derivam dela.
- **`apps/web/src/components/avatar/garment-geometry.ts`** (novo): construtores por categoria
  (`buildTorsoGarmentGeometry`, `buildSleeveGeometry`, `buildTrouserHipGeometry`/`Sections`,
  `buildTrouserLegGeometry`, `buildSkirtGeometry`, `buildFootwearGeometry`,
  `torsoFrontZ`, `torsoRingAxes`) — peça = seção do corpo inflada; mangas/pernas/calçado no
  espaço local do membro; cós envolve também o topo da coxa abaixo do entrepernas.
- **`apps/web/src/components/avatar/garment-layer.tsx`**: reescrito sobre os construtores;
  colares como anel elíptico no anel superior do casco (`NeckRing`), carcela/placket
  segmentado na frente real (`torsoFrontZ`), vão da gola girado para a frente, calçado no
  grupo da perna, `coverage` = fração do braço total.
- **`apps/web/src/components/avatar/garment-texture.ts`**: removido `offset.x = 0.5`
  (UVs agora são baked por malha).
- **`apps/web/src/components/avatar/tube-geometry.ts`**: tubo assimétrico + UVs + caps.
- **`apps/api/src/services/image_processing.py`**: `remove_background` (flood-fill),
  `_fill_color` amostrando a borda real da peça (nunca cinza inventado), encaixe `contain`
  + extensão de bordas, emenda lateral, atlas validado antes de `completed`.
- **Testes**: `apps/api/tests/test_multiview.py` (16 testes de integridade do atlas).

## Princípio da correção

Toda peça passou a derivar das **mesmas seções corporais** (`body-profile.ts`) que geram o avatar:
roupa = seção do corpo inflada pela folga da categoria. Com folga ≥ 0, atravessamento
(peitoral, glúteos, coxa, manga no braço) deixa de ser possível **por construção** — em vez de
números mágicos por peça que estouravam em poses. Mangas, pernas e calçados são montados **no
espaço local do grupo do membro** (mesmo transform do corpo), logo coaxiais por definição.

## O que foi corrigido (etapas 2–7)

| # | Defeito (auditoria) | Correção | Evidência visual |
|---|---------------------|----------|------------------|
| 1 | Roupa e corpo tinham perfis independentes → atravessamento no peitoral/glúteo/coxa | Corpo e roupas derivam de `body-profile`; roupa = seção inflada | Lateral/3-4: casco e jeans acompanham o corpo, sem pele rompendo a peça |
| 2 | Mangas destacadas do tronco, gap no ombro, raio menor que o braço | Manga anatômica a partir do deltoide; capa de ombro migra para dentro do casco | Frente/3-4: manga envolve o ombro e o braço até o punho, sem tubo destacado |
| 3 | Textura "andando" na peça (offset global deslocava todas as regiões) | UVs baked por malha (cilíndrico completo com frente em u=0.5; manga/perna em sub-regiões); `offset.x=0.5` removido | Listras horizontais contínuas no casco, mangas e pernas |
| 4 | Fundo cinza da foto de produto aparecia na peça (letterbox + entre-slots) | `_fill_color` amostra faixa interna da borda (a peça real) com redança na média global; fundo composto sobre cor derivada da peça | Atlas e render: sem cinza; camisa em branco listrado, jeans em azul |
| 5 | Colarinho flutuando (anel circular fixo) e carcela/placket enterrada no peitoral (z fixo) | Gola como anel elíptico no anel superior do casco; placket segmentado seguindo `torsoFrontZ` | Frente/costas: colarinho assentado no ombro, carcela de botões visível na frente |
| 6 | Vão da gola social ficava nas costas | Arco da gola girado para abrir à frente | Frente: abertura do colarinho na frente, como camisa real |
| 7 | Calça com "bolsa" arredondada solta sobre as pernas (perfil) | Abaixo do entrepernas o cós envolve também o topo das coxas (união de envelope) — base do cós coincide com a superfície das pernas | Lateral (zoom): assento flui para a coxa, sem bolsa nem borda arredondada |
| 8 | Comprimento de manga errado por categoria (camisa/jaqueta paravam no cotovelo) | `coverage` redefinido como fração do braço **total** (manga curta ≈ 0.22, punho ≈ 0.94) | Camisa listrada: mangas longas até o punho |

## Resultado das vistas (fotos reais de produto: camiseta listrada, calça jeans, tênis)

| Vista | Observação |
|-------|-----------|
| Frente | Casco listrado contínuo, carcela de botões na frente, colarinho assentado; jeans contínuo na cintura→perna; sem cinza, sem atravessamento |
| Costas | Costura cilíndrica esperada; listras contínuas; jeans sem borbulha |
| Esquerda/Direita | Manga envolve o braço até o punho; assento do jeans flui para a coxa (sem bolsa); sem pele rompendo a peça |
| 3/4 | Encaixe de ombro/casaquinho coerente; jeans contínuo |

![Provador 3/4 com camiseta listrada, calça jeans e tênis](assets/roupas-3d-3-4.png)

## Regressão

- **pytest 48/48** (`test_auth`, `test_avatar`, `test_daily_look`, `test_multiview`) — inclui os
  16 testes de integridade do atlas.
- **TypeScript `tsc --noEmit`** limpo em `apps/web`.
- Baseline anterior (avatar + provador reconstruídos): pytest 44/44, CDP 35/35, testes A–J —
  preservado; os 4 testes novos são do atlas corrigido.

## Limitações declaradas (sem promessa de fidelidade perfeita)

1. **Reconstrução paramétrica local** — sem provedor externo de fotogrametria nem credenciais.
   A geometria é procedural a partir das medidas do avatar e das fotos; não é body scan.
2. **Textura é projeção** das fotos em 4 quadrantes com emenda interpolada nas laterais —
   estampas que atravessam costuras ficam aproximadas.
3. **Fundo removido por flood-fill** a partir das bordas, quando o fundo é razoavelmente
   uniforme; foto com fundo complexo/sombra pronunciada mantém resíduo (nunca corta a peça
   para esconder defeito).
4. **Fotos de detalhe não entram no atlas** — inspeção no painel, sem inventar geometria.
5. **`processing` é transitório** (síncrono, Pillow local) — estados persistidos são
   `incomplete_photos`/`limited`/`completed`/`failed`.
6. **Sem Docker/PostgreSQL** — SQLite local (decisão de ambiente, não de arquitetura).
7. **Imagens de referência** do pedido não chegaram ao ambiente; validação foi com fotos reais
   de produto presentes no ambiente.
