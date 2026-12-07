import { z } from 'zod';
import { UUIDSchema, DateTimeSchema } from './common';
import { GarmentSchema } from './garment';
import { OutfitSchema, OutfitItemSchema } from './outfit';
import { WeatherDataSchema } from './weather';

export const AIProviderSchema = z.enum(['openai', 'anthropic', 'google', 'mock']);
export type AIProvider = z.infer<typeof AIProviderSchema>;

export const EventDescriptionSchema = z.object({
  description: z.string().min(5).max(2000),
  userId: UUIDSchema,
  context: z.object({
    date: z.string().date().optional(),
    time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
    city: z.string().optional(),
    country: z.string().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    isIndoor: z.boolean().optional(),
    dressCode: z.string().optional(),
    formality: z.number().int().min(1).max(10).optional(),
    temperature: z.number().optional(),
    condition: z.string().optional(),
    avoidItems: z.array(UUIDSchema).default([]),
    mustIncludeItems: z.array(UUIDSchema).default([]),
    notes: z.string().max(1000).optional(),
  }).optional(),
});
export type EventDescription = z.infer<typeof EventDescriptionSchema>;

export const ParsedEventSchema = z.object({
  eventType: z.string().max(50).nullable(),
  dateTime: z.string().datetime().nullable(),
  location: z.object({
    city: z.string().nullable(),
    country: z.string().nullable(),
    isIndoor: z.boolean().nullable(),
  }).nullable(),
  dressCode: z.string().nullable(),
  formality: z.number().int().min(1).max(10).nullable(),
  weather: z.object({
    temperature: z.number().nullable(),
    condition: z.string().nullable(),
    precipitation: z.number().nullable(),
    windSpeed: z.number().nullable(),
  }).nullable(),
  requirements: z.object({
    comfort: z.number().int().min(1).max(10).default(5),
    mobility: z.number().int().min(1).max(10).default(5),
    warmth: z.number().int().min(1).max(10).default(5),
    formality: z.number().int().min(1).max(10).default(5),
    style: z.array(z.string()).default([]),
    avoidStyles: z.array(z.string()).default([]),
    requiredCategories: z.array(z.string()).default([]),
    avoidCategories: z.array(z.string()).default([]),
  }),
  assumptions: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
});
export type ParsedEvent = z.infer<typeof ParsedEventSchema>;

export const OutfitRecommendationItemSchema = z.object({
  garmentId: UUIDSchema,
  layer: z.enum(['base', 'top', 'bottom', 'dress', 'outerwear', 'footwear', 'accessory_body', 'accessory_head', 'eyewear', 'bag']),
  reasoning: z.string(),
  confidence: z.number().min(0).max(1),
  alternatives: z.array(UUIDSchema).default([]),
});
export type OutfitRecommendationItem = z.infer<typeof OutfitRecommendationItemSchema>;

export const OutfitRecommendationSchema = z.object({
  id: UUIDSchema,
  name: z.string().min(1).max(100),
  description: z.string().max(500),
  items: z.array(OutfitRecommendationItemSchema),
  score: z.number().min(0).max(100),
  occasionMatch: z.number().min(0).max(100),
  weatherMatch: z.number().min(0).max(100),
  styleMatch: z.number().min(0).max(100),
  colorHarmony: z.number().min(0).max(100),
  comfortScore: z.number().min(0).max(100),
  missingCategories: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
  reasoning: z.string(),
});
export type OutfitRecommendation = z.infer<typeof OutfitRecommendationSchema>;

export const RecommendationRequestSchema = z.object({
  userId: UUIDSchema,
  event: EventDescriptionSchema,
  parsedEvent: ParsedEventSchema.optional(),
  weather: WeatherDataSchema.optional(),
  availableGarments: z.array(GarmentSchema),
  stylePreferences: z.object({
    preferredStyles: z.array(z.string()),
    avoidedStyles: z.array(z.string()),
    favoriteColors: z.array(z.string()),
    avoidedColors: z.array(z.string()),
    comfortPriority: z.number().int().min(1).max(10),
    formalityPreference: z.number().int().min(1).max(10),
    fitPreference: z.enum(['slim', 'regular', 'loose', 'oversized']),
  }).optional(),
  maxRecommendations: z.number().int().min(1).max(10).default(5),
  includeAlternatives: z.boolean().default(true),
});
export type RecommendationRequest = z.infer<typeof RecommendationRequestSchema>;

export const RecommendationResponseSchema = z.object({
  recommendations: z.array(OutfitRecommendationSchema),
  parsedEvent: ParsedEventSchema,
  generatedAt: DateTimeSchema,
  provider: AIProviderSchema,
  model: z.string(),
});
export type RecommendationResponse = z.infer<typeof RecommendationResponseSchema>;

export const RecommendationFeedbackSchema = z.object({
  recommendationId: UUIDSchema,
  userId: UUIDSchema,
  action: z.enum(['applied', 'saved', 'dismissed', 'modified', 'rated']),
  rating: z.number().min(1).max(5).optional(),
  modifications: z.array(z.object({
    garmentId: UUIDSchema,
    action: z.enum(['added', 'removed', 'replaced']),
    replacementId: UUIDSchema.optional(),
  })).default([]),
  notes: z.string().max(1000).optional(),
});
export type RecommendationFeedback = z.infer<typeof RecommendationFeedbackSchema>;

export const GarmentAnalysisSchema = z.object({
  garmentId: UUIDSchema,
  category: z.string().nullable(),
  subcategory: z.string().nullable(),
  primaryColor: z.string().nullable(),
  secondaryColors: z.array(z.string()).default([]),
  pattern: z.string().nullable(),
  material: z.string().nullable(),
  style: z.array(z.string()).default([]),
  formality: z.number().int().min(1).max(10).default(5),
  season: z.array(z.string()).default([]),
  occasions: z.array(z.string()).default([]),
  condition: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  needsReview: z.boolean().default(false),
  reviewReasons: z.array(z.string()).default([]),
});
export type GarmentAnalysis = z.infer<typeof GarmentAnalysisSchema>;

export const GarmentAnalysisRequestSchema = z.object({
  images: z.array(z.string().url()).min(1).max(5),
  userHints: z.object({
    category: z.string().optional(),
    brand: z.string().optional(),
    size: z.string().optional(),
    material: z.string().optional(),
  }).optional(),
});
export type GarmentAnalysisRequest = z.infer<typeof GarmentAnalysisRequestSchema>;

export const GenerationJobSchema = z.object({
  id: UUIDSchema,
  userId: UUIDSchema,
  type: z.enum(['garment_3d', 'garment_analysis', 'outfit_preview', 'virtual_tryon', 'avatar_generation']),
  status: z.enum(['queued', 'processing', 'completed', 'failed', 'cancelled']),
  progress: z.number().min(0).max(100).default(0),
  input: z.record(z.unknown()),
  output: z.record(z.unknown()).nullable(),
  error: z.string().nullable(),
  attempts: z.number().int().default(0),
  maxAttempts: z.number().int().default(3),
  provider: z.string().nullable(),
  startedAt: DateTimeSchema.nullable(),
  completedAt: DateTimeSchema.nullable(),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type GenerationJob = z.infer<typeof GenerationJobSchema>;

export const CreateGenerationJobSchema = GenerationJobSchema.omit({
  id: true,
  status: true,
  progress: true,
  output: true,
  error: true,
  attempts: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateGenerationJob = z.infer<typeof CreateGenerationJobSchema>;

export const JobStatusResponseSchema = z.object({
  job: GenerationJobSchema,
  estimatedTimeRemaining: z.number().nullable(),
});
export type JobStatusResponse = z.infer<typeof JobStatusResponseSchema>;