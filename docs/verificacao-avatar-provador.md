# Verificação — Reconstrução do Avatar 3D e do Provador

Data da validação: 22/10/2026. Suítes executadas: **pytest 44/44**, **TypeScript `tsc` limpo**,
**verificação CDP (navegador real) 35/35** cobrindo os 10 testes obrigatórios A–J.

As causas registradas antes das alterações estão em `docs/auditoria-avatar-provador.md`.

## Resultado dos 10 testes obrigatórios (CDP headless, Chrome real)

| # | Teste | Resultado | Evidência principal |
|---|-------|-----------|---------------------|
| A | Avatar como malha humana contínua | OK | Cena com exatamente 5 meshes nomeadas (`body-torso-head`, `body-arm-left/right`, `body-leg-left/right`), **0 geometrias `SphereGeometry`**, 5.202 triângulos; 5 vistas (frente/costas/esquerda/direita/3-4) com screenshots distintos do mesmo modelo; órbita livre após preset |
| B | Personalização real de silhueta | OK | Altura 175→150 muda o screenshot do canvas em tempo real; salvar persiste `height_cm=175`, `shoulders_cm=52` no servidor |
| C | Fotos por ângulo no cadastro | OK | 4 espaços independentes com rótulo e instrução próprios; instruções corretas por categoria (calçado, óculos, bolsa, boné); badge evolui de `Reconstrução Limitada (0/4 fotos)` a `Reconstrução 360° Completa` com os 4 envios |
| D | Fidelidade visual da textura | OK | Amostragem de pixels do `texture.jpg` gerado: quadrante frente = foto frontal (vermelha), costas = azul, laterais = verde/amarelo — **cada face usa a foto do próprio ângulo**, nunca a frontal esticada |
| E | Fotos adicionais (detalhes) | OK | "Adicionar mais fotos" anexa prévia de detalhe; peça final salva com `front,back,left,right,detail` rotulados individualmente |
| F | Cadastro incompleto honesto | OK | Com 1 foto: badge `Reconstrução Limitada (1/4 fotos)`; ao salvar, aviso "reconstrução limitada aos ângulos enviados"; card exibe `Textura parcial` |
| G | Persistência | OK | Após reload, peças e estados intactos no cliente e no servidor (`completed`/`limited`); ângulos nunca misturados |
| H | Camisa + calça + calçado | OK | 3 peças vestidas simultaneamente, badges `360°`/`Parcial` nas camadas, 4 `texture.jpg` reais carregados, vistas frente/costas funcionam |
| I | Falha preserva arquivos | OK | Falha **real** provocada (diretório no lugar de `texture.jpg` faz `save_jpeg` lançar): `asset_status=failed`, **8/8 arquivos originais inalterados**, badge "Falha ao processar — foto preservada", botão Reprocessar reconstrói até `completed` sem reenviar fotos |
| J | Desktop e celular | OK | Desktop 1440px renderiza; celular 390×844 com canvas + barra de vistas utilizável nas duas telas |

## Testes de backend (`apps/api/tests/test_multiview.py`, 12 novos)

- **Whitelist de ângulos**: `422` com mensagem nomeando o rótulo inválido em upload e PATCH; os 5 ângulos aceitos são aceitos.
- **Estados persistidos**: só frente → `limited` (com textura); 4 ângulos → `completed`; só detalhe → `incomplete_photos` sem ativo (não é "failed"); `headwear` completa com front+back.
- **Matriz por categoria** casada com o frontend (`tops/footwear/bags`, `eyewear`, `headwear`, `jewelry`…).
- **Atlas por quadrantes**: cada quadrante bate com a foto do próprio ângulo; sem costas usa frente desfocada (cor preservada, nunca vazio); uma foto lateral cobre os dois lados (regra documentada).
- **Falha preserva arquivos + retry**: exceção simulada → `failed`, fotos no disco intactas, retry recupera.

## O que foi alterado (resumo)

- **Avatar**: `avatar-body.tsx` (tubos únicos contínuos, sem esferas de junta, `name` por região), `avatar-canvas.tsx` (estúdio, barra interna de vistas/zoom, `onCreated` expondo `scene/gl/camera` para verificação), `lib/avatar.ts` e `tube-geometry.ts`.
- **Cadastro**: `multi-angle-capture.tsx` (instruções por categoria: eyewear/bags/headwear/jewelry), `wardrobe/page.tsx` (ângulos essenciais derivados da categoria, badge prioriza `asset_status`, textura visível em `limited`, badge com contagem correta da categoria).
- **Backend**: `garments.py` (whitelist `ALLOWED_ANGLES`/`ATLAS_ANGLES`, `_load_views` ignora `detail`, só-detalhes → `incomplete_photos`, filtro `has_asset` aceita `limited`), `image_processing.py` (`evaluate_photo_coverage` sincronizado com o frontend).
- **Testes**: `tests/test_multiview.py` (12 testes).

## Limitações declaradas (sem promessa de fidelidade perfeita)

1. **Sem provedor externo de fotogrametria/3D** — não há credenciais nem serviço contratado. A reconstrução é **paramétrica e local**: atlas de 4 fotos projetadas em casca cilíndrica + geometria por categoria. Não é fotogrametria nem body scan.
2. **Sem body scan** — medidas do avatar são digitadas/estimadas pelo usuário; a silhueta é anatômica e contínua, porém **procedural** (5.202 triângulos), não um modelo fotorealista.
3. **A textura é uma projeção** das fotos em 4 quadrantes com emenda interpolada nas laterais — peças com estampas que atravessam costuras vão parecer aproximadas.
4. **Fotos de detalhe não entram no atlas** — servem para inspeção no painel, sem inventar geometria não fotografada.
5. **`processing` é transitório**: o processamento é síncrono (Pillow local) dentro do próprio request; o estado não é persistido — por isso a API não expõe `processing` durável, e a UI mostra os estados reais (`incomplete_photos`/`limited`/`completed`/`failed`).
6. **Teste I**: a falha foi produzida por exceção real no `save_jpeg` (obstáculo físico no disco); o pytest cobre o mesmo caminho com exceção injetada por `monkeypatch`. Nenhum arquivo original é descartado nos dois caminhos.
7. **Imagens de referência** descritas no pedido não chegaram ao ambiente — o avatar seguiu a descrição textual; screenshots estão em `C:\Users\rafael.morais\AppData\Local\Temp\opencode\vesteai-shots\tarefa4-*.png` para conferência visual.
8. **SQLite local** (sem Docker/PostgreSQL) — decisão de ambiente, não de arquitetura.
