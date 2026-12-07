# Auditoria do Sistema de Roupas 3D — Causas Concretas dos Defeitos

Data: 22/10/2026. Método: leitura de ponta a ponta (frontend, API, banco,
arquivos em disco) + observação visual do provador com fotos reais
(camiseta listrada, calça jeans, tênis) capturada em 5 ângulos.

## Defeitos observados no aplicativo (evidência)

Capturas em `Temp/opencode/auditoria-3d/provador-*.png`:

1. Peitorais, abdômen e glúteos do avatar atravessam camisa e calça
   (manchas de pele visíveis no tórax, cintura e quadril, vistas frontal,
   lateral e traseira).
2. A calça não cobre o quadril: o bumbum aparece inteiro por trás; as duas
   pernas da calça são cilindros largos que se fundem no meio.
3. As mangas são tubos destacados do tronco, com gap no ombro e raio menor
   que o braço — o braço atravessa a manga.
4. O tênis é quase invisível: geometria com 5 cm de altura espremida dentro
   de um pé de ~9,6 cm até o tornozelo.
5. A textura tem o fundo branco da foto de produto virando parte da roupa
   (estrias brancas verticais nas pernas da calça e nas laterais do torso).
6. As laterais do atlas mostram a foto esmagada ~8× na vertical (listras
   finas densas distintas das listras corretas da frente).

## Causas raiz (módulo responsável)

### C1 — Corpo e roupas usam malhas de seções DIFERENTES
- O corpo visível é `human-mesh-generator.ts` (`generateAnatomicalRing`):
  seções assimétricas frente/costas, deslocamento `cz` para glúteos
  (−0,14·hipsR), peitoral (+0,03·chestR), quadríceps e panturrilha, e
  achatamento (flatness) distinto por lado.
- As roupas usam `torsoAt(rig)` (`lib/avatar.ts`), que interpola
  `rig.torsoRings`: elipses centradas, sem `cz`, sem assimetria. No tórax o
  corpo alcança ≈0,95·chestR à frente; a camisa só 0,74·chestR + ease →
  atravessamento garantido. Idem glúteos no quadril.
- Módulos: `garment-layer.tsx` (ProfileShell/Sleeves/TrouserLeg) ×
  `human-mesh-generator.ts`.

### C2 — Calça sem peça tronco coerente
- `BottomsPiece`: "cós pélvico" termina abaixo da linha do quadril sem
  envolver glúteos (mesma causa da C1) e as pernas são cilindros com
  raio maior que metade da distância entre elas → sobreposição no meio e
  virilha exposta.
- Módulo: `garment-layer.tsx` (`BottomsPiece`, `TrouserLeg`).

### C3 — Mangas destacadas e menores que o braço
- `Sleeves` começa em y=+0,025 local, abaixo do topo do deltoide (+0,04 do
  perfil do braço), e com raio `rUpper+ease` menor que o deltoide
  (1,25·rUpper) → ombro do corpo aparece acima; perfil linear sem os anéis
  anatômicos (deltoide/bíceps/olécrano).
- Módulo: `garment-layer.tsx` (`Sleeves`).

### C4 — Calçado menor que o pé
- `FootwearPiece`: upper de 5,3 cm cobrindo só a base de um pé cujo
  tornozelo fica em 9,6 cm e cujo bico alcança z≈0,19 (sapato só até
  0,135) → pé engole o sapato.
- Módulo: `garment-layer.tsx` (`FootwearPiece`).

### C5 — Recorte de fundo descartado antes do atlas
- O upload salva o recorte RGBA (`*_cut.png`), mas `_load_views` →
  `load_picture` → `_as_rgb` converte para RGB jogando fora o alfa: os
  pixels do fundo (branco de produto) voltam para o atlas.
- Módulo: `services/image_processing.py` (`_open`), `api/v1/garments.py`
  (`_load_views`).

### C6 — `_stitch` destrói as laterais
- Cada banda faz `blended.resize((width, height//8))`: redimensiona a imagem
  INTEIRA para o tamanho da banda em vez de recortar a faixa → foto esmagada
  8× verticalmente em cada lateral. Além disso a emenda entre frente e
  lateral acontece na horizontal (bandas), quando a costura do cilindro é
  vertical.
- Módulo: `services/image_processing.py` (`_stitch`).

### C7 — Mesmo mapeamento UV para todas as sub-malhas
- Cada perna, manga e casca recebe a textura COMPLETA (frente central em
  u=0,5 via `texture.offset.x` global): cada perna mostra as duas pernas da
  foto; mangas mostram o torso; sem sub-regiões por peça.
- Módulos: `garment-texture.ts` (offset global), `tube-geometry.ts` (UV
  genérico), `garment-layer.tsx`.

### C8 — Sem alinhamento vertical da peça na foto
- `_fit_cover` corta a foto para a proporção do slot (recorta mangas e
  laterais) e a foto inteira (com fundo) vira a peça inteira: colarinho e
  barras não caem nas alturas certas.
- Módulo: `services/image_processing.py` (`_fit_cover`, `build_texture_atlas`).

## Modificações implementadas (resumo)

1. Seções corporais compartilhadas (`body-profile.ts`): corpo e roupas
   passam a derivar da MESMA função de seção; roupas = seção do corpo
   inflada por categoria/medida → atravessamento estruturalmente impossível
   com ease ≥ 0.
2. Construtores de malha de roupa por categoria
   (`garment-geometry.ts`): casca de tronco com continuação sobre ombro,
   mangas seguindo o perfil real do braço a partir do deltoide, calça com
   cós+quadril envolvendo glúteos e pernas com tope escondido, calçado
   envolvendo o perfil do pé com sola.
3. Atlas corrigido (backend): recorte RGBA preservado, encaixe
   `contain` + extensão de bordas (a peça nunca é cortada), emenda lateral
   horizontal correta (substitui o `_stitch` quebrado), costas sem espelhar
   (texto legível), fundo preenchido com a própria peça desfocada — nunca
   branco puro.
4. UVs queimados por malha (frente da casca no slot frontal; manga no
   quartel da manga da foto; perna na metade própria da foto, frente e
   costas), sem offset global de textura.
5. Gate de qualidade do ativo: atlas validado (tamanho + variância) antes de
   marcar `completed`; falha registra `failed` preservando as fotos.
