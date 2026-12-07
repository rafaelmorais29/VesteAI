import { z } from 'zod';
import { UUIDSchema, DateTimeSchema } from './common';

export const OutfitLayerSchema = z.enum([
  'base',
  'top',
  'bottom',
  'dress',
  'outerwear',
  'footwear',
  'accessory_body',
  'accessory_head',
  'eyewear',
  'bag',
]);
export type OutfitLayer = z.infer<typeof OutfitLayerSchema>;

export const OutfitItemSchema = z.object({
  id: UUIDSchema,
  outfitId: UUIDSchema,
  garmentId: UUIDSchema,
  layer: OutfitLayerSchema,
  sortOrder: z.number().int().default(0),
  position: z.object({
    x: z.number().default(0),
    y: z.number().default(0),
    z: z.number().default(0),
    rotationX: z.number().default(0),
    rotationY: z.number().default(0),
    rotationZ: z.number().default(0),
    scale: z.number().default(1),
  }).optional(),
  isVisible: z.boolean().default(true),
  createdAt: DateTimeSchema,
});
export type OutfitItem = z.infer<typeof OutfitItemSchema>;

export const OutfitSchema = z.object({
  id: UUIDSchema,
  userId: UUIDSchema,
  avatarId: UUIDSchema.nullable(),
  name: z.string().min(1).max(100),
  description: z.string().max(500).nullable(),
  occasion: z.string().max(100).nullable(),
  tags: z.array(z.string().max(30)).default([]),
  previewImageUrl: z.string().url().nullable(),
  thumbnailUrl: z.string().url().nullable(),
  isFavorite: z.boolean().default(false),
  isArchived: z.boolean().default(false),
  wearCount: z.number().int().nonnegative().default(0),
  lastWornAt: DateTimeSchema.nullable(),
  rating: z.number().min(1).max(5).nullable(),
  notes: z.string().max(1000).nullable(),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type Outfit = z.infer<typeof OutfitSchema>;

export const OutfitWithItemsSchema = OutfitSchema.extend({
  items: z.array(OutfitItemSchema),
});
export type OutfitWithItems = z.infer<typeof OutfitWithItemsSchema>;

export const CreateOutfitSchema = OutfitSchema.omit({
  id: true,
  userId: true,
  wearCount: true,
  lastWornAt: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateOutfit = z.infer<typeof CreateOutfitSchema>;

export const UpdateOutfitSchema = CreateOutfitSchema.partial();
export type UpdateOutfit = z.infer<typeof UpdateOutfitSchema>;

export const CreateOutfitItemSchema = OutfitItemSchema.omit({
  id: true,
  outfitId: true,
  createdAt: true,
});
export type CreateOutfitItem = z.infer<typeof CreateOutfitItemSchema>;

export const UpdateOutfitItemSchema = CreateOutfitItemSchema.partial().extend({
  id: UUIDSchema,
});
export type UpdateOutfitItem = z.infer<typeof UpdateOutfitItemSchema>;

export const OutfitFiltersSchema = z.object({
  occasion: z.string().optional(),
  isFavorite: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  search: z.string().optional(),
  sortBy: z.enum(['createdAt', 'name', 'wearCount', 'lastWornAt', 'rating']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type OutfitFilters = z.infer<typeof OutfitFiltersSchema>;

export const OccasionSchema = z.enum([
  'work',
  'casual',
  'formal',
  'party',
  'date',
  'wedding',
  'interview',
  'gym',
  'beach',
  'travel',
  'home',
  'shopping',
  'dinner',
  'brunch',
  'ceremony',
  'festival',
  'outdoor',
  'religious',
  'school',
  'other',
]);
export type Occasion = z.infer<typeof OccasionSchema>;