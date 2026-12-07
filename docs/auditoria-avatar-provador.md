# Auditoria — Avatar 3D e provador (VesteAI)

Registrada **antes** das alterações, conforme a ordem de implementação exigida.

## 1. Por que o avatar parece um manequim articulado

`apps/web/src/components/avatar/avatar-body.tsx` constrói o corpo com ~30 primitivas
independentemente posicionadas:

- Esferas visíveis de deltoide, bíceps, cotovelo, punho, quadril, joelho, patela,
  panturrilha, tornozelo e três elipsoides por pé.
- Cilindros separados para braço, antebraço, coxa e panturrilha.
- Dedos como cápsulas soltas; cabeça como duas esferas.

Só o tronco é malha contínua (tubo de anéis). Cada articulação aparece como uma
bola junta — a leitura é de "boneco de madeira articulado", exatamente o problema
apontado. Não há buracos, mas há interseções aparentes e segmentação.

## 2. Por que a roupa parece "aplicada" no corpo

`apps/web/src/components/avatar/garment-layer.tsx`:

- Camisa = `cylinderGeometry` aberta + esfera de ombro + torus de gola, soltos.
- Manga = cilindro reto, sem acompanhar o eixo do braço com afunilamento anatômico.
- Calça = dois cilindros de seção constante.
- Textura: atlas cilíndrico centrado na foto frontal; sem foto de costas/laterais,
  as demais faces recebem a **própria frontal borrada** (o backend já avisava isso
  na UI — limitação honesta, mas aí a mesma foto está em toda a volta).

## 3. Fluxo de cadastro com uma única foto

- `garment-photo-picker.tsx` = um arquivo; `wardrobe/page.tsx::uploadPhoto` fixa
  `angle='front'`.
- O banco já suporta múltiplas imagens com ângulo (`garment_images.angle`) e
  `_load_views` já agrupa por ângulo para o atlas — o backend estava pronto para
  multi-vista; o fluxo principal nunca solicitou mais de uma foto.

## 4. Pipeline de reconstrução

- `rebuild_visual_asset` gera `texture.jpg` (format=`texture`, provider=`local`),
  estados apenas `none/completed/failed`; não registra quais ângulos foram usados
  nem o que foi preenchido por aproximação.
- Não existe provedor de fotogrametria configurado (sem credenciais, sem serviço
  documentado). Regra inegociável 11: **não simular integração de IA inexistente**.
  A reconstrução continuará local: geometria paramétrica por categoria + textura
  multi-vista real a partir das fotos enviadas.

## 5. Ajuste das roupas

- O schema `GarmentMeasurements` (waist_width_cm, chest_width_cm, sleeve_length_cm,
  inseam_cm…) já existe, mas o provador não usa nenhuma medida de roupa: o caimento
  é sempre o mesmo `ease` fixo.

## 6. Infraestrutura aproveitada (o que funciona e será preservado)

- `tube-geometry.ts`: gerador de superfície de revolução com interpolação
  Catmull-Rom e UVs — base sólida para a nova malha (será estendido com
  linha de centro espacial).
- `garment_images.angle`, `_load_views`, `build_texture_atlas` com back/side.
- Slots de camada no provador (tops/bottoms/dresses/outerwear/footwear/accessories)
  e outfits API para "salvar look".
- Todos os controles de personalização exigidos já existem na tela de avatar
  (altura, ombros, tórax, cintura, quadril, pescoço, bíceps, coxa, panturrilha,
  braço, perna, proporção das pernas), com peso/altura armazenados separadamente
  das medidas.
