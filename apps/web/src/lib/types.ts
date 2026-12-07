/**
 * Types shared with the FastAPI backend. Kept in sync manually with
 * `apps/api/src/schemas/__init__.py`.
 */

export interface GarmentImage {
  id: string;
  garment_id: string;
  url: string;
  thumbnail_url: string | null;
  angle: string;
  is_primary: boolean;
  width: number | null;
  height: number | null;
  file_size: number | null;
  mime_type: string | null;
  /** Recorte derivado da própria foto (fundo removido), quando foi possível. */
  background_removed: boolean;
  processed_url: string | null;
  created_at: string;
}

/**
 * Ativo visual gerado a partir das fotos da peça (atlas cilíndrico no
 * provador). `provider` identifica quem processou — hoje, sempre local.
 */
export interface GarmentAsset {
  id: string;
  garment_id: string;
  url: string;
  format: string;
  version: number;
  provider: string;
  quality: string;
  status: string;
  file_size: number | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Medidas reais da peça (quando cadastradas). O provador usa estas medidas
 * para ajustar a folga: com cintura/manga/comprimento informados, a peça
 * vestida fica do tamanho real em vez de um "tamanho padrão".
 */
export type SleeveStyle = 'sleeveless' | 'short' | 'elbow' | 'long';

export interface GarmentPhotoFit {
  length_to_width: number;
  waist_to_chest: number;
  hem_to_chest: number;
  sleeve_end: number;
  neckline: 'crew' | 'round' | 'v';
  neck_depth: number;
  left_sleeve_bands?: string | null;
  right_sleeve_bands?: string | null;
  left_sleeve_color?: string | null;
  right_sleeve_color?: string | null;
}

export interface GarmentMeasurements {
  shoulder_width_cm?: number | null;
  chest_width_cm?: number | null;
  waist_width_cm?: number | null;
  hip_width_cm?: number | null;
  sleeve_length_cm?: number | null;
  sleeve_style?: SleeveStyle | null;
  photo_sleeve_style?: Exclude<SleeveStyle, 'sleeveless'> | null;
  photo_fit?: GarmentPhotoFit | null;
  garment_length_cm?: number | null;
  neck_circumference_cm?: number | null;
  waistband_cm?: number | null;
  hip_circumference_cm?: number | null;
  thigh_circumference_cm?: number | null;
  knee_circumference_cm?: number | null;
  ankle_circumference_cm?: number | null;
  inseam_cm?: number | null;
  outseam_cm?: number | null;
  rise_cm?: number | null;
  bust_cm?: number | null;
  underbust_cm?: number | null;
  foot_length_cm?: number | null;
  foot_width_cm?: number | null;
  heel_height_cm?: number | null;
  platform_height_cm?: number | null;
  label_size?: string | null;
  brand_size?: string | null;
}

export interface Garment {
  id: string;
  name: string;
  category: GarmentCategory;
  subcategory: string | null;
  custom_category?: string | null;
  cut?: string | null;
  brand: string | null;
  primary_color: string | null;
  secondary_colors: string[];
  pattern: string | null;
  material: string | null;
  label_size: string | null;
  measurements?: GarmentMeasurements | null;
  season: string | null;
  style: string | null;
  occasions: string[];
  formality: number;
  condition: string;
  currency: string;
  tags: string[];
  notes: string | null;
  is_favorite: boolean;
  is_archived: boolean;
  wear_count: number;
  last_worn_at: string | null;
  asset_status: string;
  images: GarmentImage[];
  asset?: GarmentAsset | null;
  created_at: string;
  updated_at: string;
}

export type GarmentCategory =
  | 'tops'
  | 'bottoms'
  | 'dresses'
  | 'outerwear'
  | 'footwear'
  | 'accessories'
  | 'eyewear'
  | 'headwear'
  | 'bags'
  | 'jewelry'
  | 'other';

export interface GarmentPage {
  data: Garment[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface Shelf {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  cover_image_url: string | null;
  color: string;
  is_system: boolean;
  sort_order: number;
  garment_count: number;
  created_at: string;
  updated_at: string;
}

export interface WeatherSnapshot {
  data: {
    location: Record<string, unknown>;
    current: {
      temperature: number | null;
      apparent_temperature: number | null;
      humidity: number | null;
      wind_speed: number | null;
      condition: string;
      condition_description: string;
      precipitation: number;
      precipitation_probability?: number | null;
      uv_index: number;
      observed_at: string | null;
    };
    hourly: Array<{ time: string; temperature: number | null; precipitation_probability: number | null }>;
    daily: Array<{
      date: string;
      temperature_max: number;
      temperature_min: number;
      condition: string;
      precipitation_probability: number;
    }>;
    fetched_at: string;
    source: string;
    expires_at: string;
    stale?: boolean;
  };
  from_cache: boolean;
}

export interface Recommendation {
  rating?: number | null;
  id: string;
  name: string;
  description: string;
  items: Array<{
    garment_id: string;
    layer: string;
    reasoning: string;
    confidence: number;
    alternatives?: string[];
    garment_name?: string | null;
    photo_url?: string | null;
  }>;
  score: number;
  occasion_match: number;
  weather_match: number;
  style_match: number;
  color_harmony: number;
  comfort_score: number;
  missing_categories: string[];
  warnings: string[];
  reasoning: string;
}

export interface RecommendationResult {
  recommendations: Recommendation[];
  parsed_event: {
    event_type: string | null;
    dress_code: string | null;
    formality: number | null;
    assumptions: string[];
    confidence: number;
    weather?: { temperature?: number | null } | null;
  };
  generated_at: string;
  provider: string;
  model: string;
  history_id?: string;
  shopping_suggestions?: string[];
}

/** Resultado da busca de cidade (geocodificação forward da Open-Meteo). */
export interface GeocodeResult {
  name: string;
  admin1: string | null;
  country: string | null;
  country_code: string | null;
  latitude: number;
  longitude: number;
}

export interface GeocodeResponse {
  query: string;
  results: GeocodeResult[];
}

/**
 * Localização persistida no perfil: origem (gps/manual) e consentimento de
 * geolocalização. Coordenadas só existem se o usuário escolheu guardar.
 */
export interface UserProfile {
  display_name: string;
  default_city: string | null;
  default_country: string;
  latitude: number | null;
  longitude: number | null;
  location_source: 'gps' | 'manual' | null;
  geolocation_enabled: boolean;
  learn_from_feedback: boolean;
  weather_alerts: boolean;
}

/** Look automático do dia (GET /ai/daily-look): peças reais do acervo. */
export interface DailyLook {
  look: Recommendation;
  alternates: Recommendation[];
  parsed_event: {
    event_type: string | null;
    formality: number | null;
    assumptions: string[];
    confidence: number;
  };
  weather: {
    current: {
      temperature: number | null;
      condition_description: string;
      humidity: number | null;
      wind_speed: number | null;
      precipitation: number;
    } | null;
    today: Record<string, unknown> | null;
    source: string;
  } | null;
  weather_from_cache: boolean;
  location: {
    city: string | null;
    country: string | null;
    latitude: number | null;
    longitude: number | null;
    source: string;
  };
  notes: string[];
  exhausted: boolean;
  generated_at: string;
}

export const GARMENT_CATEGORIES: Array<{ value: GarmentCategory; label: string }> = [
  { value: 'tops', label: 'Partes de cima' },
  { value: 'bottoms', label: 'Partes de baixo' },
  { value: 'dresses', label: 'Vestidos' },
  { value: 'outerwear', label: 'Casacos e jaquetas' },
  { value: 'footwear', label: 'Calçados' },
  { value: 'accessories', label: 'Acessórios' },
  { value: 'eyewear', label: 'Óculos' },
  { value: 'headwear', label: 'Chapéus e bonés' },
  { value: 'bags', label: 'Bolsas' },
  { value: 'jewelry', label: 'Joias' },
  { value: 'other', label: 'Outros' },
];

export const SEASONS: Array<{ value: string; label: string }> = [
  { value: 'spring', label: 'Primavera' },
  { value: 'summer', label: 'Verão' },
  { value: 'autumn', label: 'Outono' },
  { value: 'winter', label: 'Inverno' },
  { value: 'all_season', label: 'Todas as estações' },
];

export const CONDITIONS: Array<{ value: string; label: string }> = [
  { value: 'new', label: 'Nova' },
  { value: 'excellent', label: 'Excelente' },
  { value: 'good', label: 'Boa' },
  { value: 'fair', label: 'Regular' },
  { value: 'worn', label: 'Desgastada' },
  { value: 'damaged', label: 'Danificada' },
];

export const COMMON_COLORS: Array<{ value: string; label: string; hex: string }> = [
  { value: 'preto', label: 'Preto', hex: '#111111' },
  { value: 'branco', label: 'Branco', hex: '#f7f7f7' },
  { value: 'cinza', label: 'Cinza', hex: '#8a8a8a' },
  { value: 'bege', label: 'Bege', hex: '#d8c3a5' },
  { value: 'marrom', label: 'Marrom', hex: '#6b4f3a' },
  { value: 'azul', label: 'Azul', hex: '#2f5d9e' },
  { value: 'verde', label: 'Verde', hex: '#3f7d54' },
  { value: 'vermelho', label: 'Vermelho', hex: '#b03030' },
  { value: 'rosa', label: 'Rosa', hex: '#d98ba6' },
  { value: 'roxo', label: 'Roxo', hex: '#6d28a8' },
  { value: 'amarelo', label: 'Amarelo', hex: '#e0b93c' },
  { value: 'laranja', label: 'Laranja', hex: '#d9782f' },
];

export function categoryLabel(category: string): string {
  return GARMENT_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

export function seasonLabel(season: string | null): string {
  if (!season) return '—';
  return SEASONS.find((item) => item.value === season)?.label ?? season;
}

export function conditionLabel(condition: string): string {
  return CONDITIONS.find((item) => item.value === condition)?.label ?? condition;
}

/** Nomes em inglês também aparecem quando a peça vem de integração/importação. */
const COLOR_ALIASES: Record<string, string> = {
  black: '#111111',
  white: '#f7f7f7',
  offwhite: '#f2efe6',
  'off-white': '#f2efe6',
  ivory: '#f4efe4',
  cream: '#efe6d4',
  gray: '#8a8a8a',
  grey: '#8a8a8a',
  beige: '#d8c3a5',
  sand: '#dcc7a8',
  brown: '#6b4f3a',
  caramel: '#a9713f',
  blue: '#2f5d9e',
  navy: '#1f3358',
  denim: '#3a5a80',
  green: '#3f7d54',
  olive: '#6b6b3a',
  red: '#b03030',
  burgundy: '#5b1f2b',
  pink: '#d98ba6',
  purple: '#6d28a8',
  violet: '#6d28a8',
  yellow: '#e0b93c',
  orange: '#d9782f',
  gold: '#c9a227',
  silver: '#c0c0c0',
};

export function colorHex(color: string | null): string {
  if (!color) return '#d4d4d4';
  const normalized = color.trim().toLowerCase();

  if (/^#[0-9a-f]{6}$/.test(normalized)) return normalized;
  if (/^#[0-9a-f]{3}$/.test(normalized)) {
    return `#${normalized[1]}${normalized[1]}${normalized[2]}${normalized[2]}${normalized[3]}${normalized[3]}`;
  }

  return (
    COMMON_COLORS.find((item) => item.value === normalized)?.hex ??
    COLOR_ALIASES[normalized] ??
    '#d4d4d4'
  );
}
