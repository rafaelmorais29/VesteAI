import { z } from 'zod';
import { UUIDSchema, DateTimeSchema } from './common';

export const GarmentCategorySchema = z.enum([
  'tops',
  'bottoms',
  'dresses',
  'outerwear',
  'footwear',
  'accessories',
  'eyewear',
  'headwear',
  'bags',
  'jewelry',
  'other',
]);
export type GarmentCategory = z.infer<typeof GarmentCategorySchema>;

export const GarmentSubcategorySchema = z.enum([
  // Tops
  'tshirt',
  'shirt_formal',
  'shirt_casual',
  'polo',
  'blouse',
  'tank_top',
  'sweater',
  'hoodie',
  'cardigan',
  'vest',
  // Bottoms
  'jeans',
  'pants_formal',
  'pants_casual',
  'shorts',
  'skirt',
  'leggings',
  // Dresses
  'dress',
  'jumpsuit',
  'romper',
  // Outerwear
  'jacket',
  'blazer',
  'coat',
  'trench_coat',
  'windbreaker',
  'poncho',
  // Footwear
  'sneakers',
  'dress_shoes',
  'casual_shoes',
  'boots',
  'sandals',
  'flip_flops',
  'loafers',
  // Accessories
  'watch',
  'bracelet',
  'necklace',
  'ring',
  'belt',
  'tie',
  'wallet',
  'scarf',
  'gloves',
  // Headwear
  'cap',
  'hat',
  'beanie',
  'headband',
  // Bags
  'backpack',
  'handbag',
  'tote',
  'clutch',
  'crossbody',
  // Eyewear
  'glasses',
  'sunglasses',
  // Other
  'other',
]);
export type GarmentSubcategory = z.infer<typeof GarmentSubcategorySchema>;

export const GarmentConditionSchema = z.enum([
  'new',
  'excellent',
  'good',
  'fair',
  'worn',
  'damaged',
]);
export type GarmentCondition = z.infer<typeof GarmentConditionSchema>;

export const GarmentSeasonSchema = z.enum([
  'spring',
  'summer',
  'autumn',
  'winter',
  'all_season',
]);
export type GarmentSeason = z.infer<typeof GarmentSeasonSchema>;

export const GarmentStyleSchema = z.enum([
  'casual',
  'sporty',
  'formal',
  'elegant',
  'minimalist',
  'streetwear',
  'classic',
  'vintage',
  'alternative',
  'creative',
  'bohemian',
  'preppy',
  'business',
  'romantic',
  'edgy',
]);
export type GarmentStyle = z.infer<typeof GarmentStyleSchema>;

export const FormalityLevelSchema = z.number().int().min(1).max(10);
export type FormalityLevel = z.infer<typeof FormalityLevelSchema>;

export const GarmentImageSchema = z.object({
  id: UUIDSchema,
  garmentId: UUIDSchema,
  url: z.string().url(),
  thumbnailUrl: z.string().url().nullable(),
  angle: z.enum(['front', 'back', 'left', 'right', 'detail', 'other']).default('front'),
  isPrimary: z.boolean().default(false),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  fileSize: z.number().int().positive().nullable(),
  mimeType: z.string().nullable(),
  backgroundRemoved: z.boolean().default(false),
  processedUrl: z.string().url().nullable(),
  createdAt: DateTimeSchema,
});
export type GarmentImage = z.infer<typeof GarmentImageSchema>;

export const GarmentAssetSchema = z.object({
  id: UUIDSchema,
  garmentId: UUIDSchema,
  url: z.string().url(),
  format: z.enum(['glb', 'gltf', 'obj', 'fbx']).default('glb'),
  version: z.number().int().positive().default(1),
  provider: z.string().max(50),
  quality: z.enum(['low', 'medium', 'high', 'ultra']).default('medium'),
  status: z.enum(['pending', 'processing', 'completed', 'failed', 'review_required']).default('pending'),
  fileSize: z.number().int().positive().nullable(),
  triangles: z.number().int().nonnegative().nullable(),
  textures: z.array(z.string().url()).default([]),
  morphTargets: z.array(z.string()).default([]),
  errorMessage: z.string().nullable(),
  processingStartedAt: DateTimeSchema.nullable(),
  processingCompletedAt: DateTimeSchema.nullable(),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type GarmentAsset = z.infer<typeof GarmentAssetSchema>;

export const GarmentMeasurementsSchema = z.object({
  // Tops
  shoulderWidthCm: z.number().positive().max(100).nullable(),
  chestWidthCm: z.number().positive().max(200).nullable(),
  waistWidthCm: z.number().positive().max(200).nullable(),
  hipWidthCm: z.number().positive().max(200).nullable(),
  sleeveLengthCm: z.number().positive().max(100).nullable(),
  garmentLengthCm: z.number().positive().max(150).nullable(),
  neckCircumferenceCm: z.number().positive().max(60).nullable(),
  // Bottoms
  waistbandCm: z.number().positive().max(150).nullable(),
  hipCircumferenceCm: z.number().positive().max(200).nullable(),
  thighCircumferenceCm: z.number().positive().max(100).nullable(),
  kneeCircumferenceCm: z.number().positive().max(80).nullable(),
  ankleCircumferenceCm: z.number().positive().max(60).nullable(),
  inseamCm: z.number().positive().max(120).nullable(),
  outseamCm: z.number().positive().max(130).nullable(),
  riseCm: z.number().positive().max(50).nullable(),
  // Dresses
  bustCm: z.number().positive().max(200).nullable(),
  underbustCm: z.number().positive().max(150).nullable(),
  // Footwear
  footLengthCm: z.number().positive().max(40).nullable(),
  footWidthCm: z.number().positive().max(15).nullable(),
  heelHeightCm: z.number().min(0).max(20).nullable(),
  platformHeightCm: z.number().min(0).max(10).nullable(),
  // General
  labelSize: z.string().max(20).nullable(),
  brandSize: z.string().max(50).nullable(),
  countryOfOrigin: z.string().max(50).nullable(),
});
export type GarmentMeasurements = z.infer<typeof GarmentMeasurementsSchema>;

export const GarmentSchema = z.object({
  id: UUIDSchema,
  userId: UUIDSchema,
  name: z.string().min(1).max(100),
  category: GarmentCategorySchema,
  subcategory: GarmentSubcategorySchema.nullable(),
  brand: z.string().max(100).nullable(),
  primaryColor: z.string().max(50).nullable(),
  secondaryColors: z.array(z.string().max(50)).default([]),
  pattern: z.string().max(100).nullable(),
  material: z.string().max(100).nullable(),
  materialComposition: z.record(z.number().min(0).max(100)).default({}),
  labelSize: z.string().max(20).nullable(),
  measurements: GarmentMeasurementsSchema.nullable(),
  season: GarmentSeasonSchema.nullable(),
  style: GarmentStyleSchema.nullable(),
  occasions: z.array(z.string().max(50)).default([]),
  formality: FormalityLevelSchema.default(5),
  condition: GarmentConditionSchema.default('good'),
  purchaseDate: z.string().date().nullable(),
  purchasePrice: z.number().nonnegative().nullable(),
  currency: z.string().max(3).default('BRL'),
  tags: z.array(z.string().max(30)).default([]),
  notes: z.string().max(1000).nullable(),
  isFavorite: z.boolean().default(false),
  isArchived: z.boolean().default(false),
  wearCount: z.number().int().nonnegative().default(0),
  lastWornAt: DateTimeSchema.nullable(),
  assetStatus: z.enum(['none', 'pending', 'processing', 'completed', 'failed']).default('none'),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type Garment = z.infer<typeof GarmentSchema>;

export const CreateGarmentSchema = GarmentSchema.omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
  wearCount: true,
  lastWornAt: true,
  assetStatus: true,
});
export type CreateGarment = z.infer<typeof CreateGarmentSchema>;

export const UpdateGarmentSchema = CreateGarmentSchema.partial();
export type UpdateGarment = z.infer<typeof UpdateGarmentSchema>;

export const GarmentFiltersSchema = z.object({
  category: GarmentCategorySchema.optional(),
  subcategory: GarmentSubcategorySchema.optional(),
  brand: z.string().optional(),
  primaryColor: z.string().optional(),
  pattern: z.string().optional(),
  material: z.string().optional(),
  season: GarmentSeasonSchema.optional(),
  style: GarmentStyleSchema.optional(),
  occasion: z.string().optional(),
  condition: GarmentConditionSchema.optional(),
  labelSize: z.string().optional(),
  isFavorite: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  hasAsset: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  search: z.string().optional(),
  sortBy: z.enum(['createdAt', 'name', 'category', 'wearCount', 'lastWornAt']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type GarmentFilters = z.infer<typeof GarmentFiltersSchema>;