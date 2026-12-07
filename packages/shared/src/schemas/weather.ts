import { z } from 'zod';
import { UUIDSchema, DateTimeSchema } from './common';

export const WeatherConditionSchema = z.enum([
  'clear',
  'mainly_clear',
  'partly_cloudy',
  'overcast',
  'fog',
  'depositing_rime_fog',
  'light_drizzle',
  'moderate_drizzle',
  'dense_drizzle',
  'light_rain',
  'moderate_rain',
  'heavy_rain',
  'light_snow',
  'moderate_snow',
  'heavy_snow',
  'rain_showers',
  'snow_showers',
  'thunderstorm',
  'thunderstorm_rain',
  'thunderstorm_hail',
]);
export type WeatherCondition = z.infer<typeof WeatherConditionSchema>;

export const WeatherDataSchema = z.object({
  location: z.object({
    city: z.string(),
    country: z.string(),
    latitude: z.number(),
    longitude: z.number(),
    timezone: z.string(),
  }),
  current: z.object({
    temperature: z.number(),
    apparentTemperature: z.number(),
    humidity: z.number().min(0).max(100),
    windSpeed: z.number().nonnegative(),
    windDirection: z.number().min(0).max(360),
    pressure: z.number().positive(),
    condition: WeatherConditionSchema,
    conditionDescription: z.string(),
    precipitation: z.number().nonnegative(),
    precipitationProbability: z.number().min(0).max(100),
    uvIndex: z.number().nonnegative(),
    visibility: z.number().nonnegative(),
    cloudCover: z.number().min(0).max(100),
    observedAt: DateTimeSchema,
  }),
  hourly: z.array(z.object({
    time: DateTimeSchema,
    temperature: z.number(),
    apparentTemperature: z.number(),
    condition: WeatherConditionSchema,
    precipitationProbability: z.number().min(0).max(100),
    precipitation: z.number().nonnegative(),
    windSpeed: z.number().nonnegative(),
    humidity: z.number().min(0).max(100),
    uvIndex: z.number().nonnegative(),
  })).default([]),
  daily: z.array(z.object({
    date: z.string().date(),
    temperatureMax: z.number(),
    temperatureMin: z.number(),
    apparentTemperatureMax: z.number(),
    apparentTemperatureMin: z.number(),
    condition: WeatherConditionSchema,
    precipitationProbability: z.number().min(0).max(100),
    precipitationSum: z.number().nonnegative(),
    windSpeedMax: z.number().nonnegative(),
    uvIndexMax: z.number().nonnegative(),
    sunrise: DateTimeSchema,
    sunset: DateTimeSchema,
  })).default([]),
  fetchedAt: DateTimeSchema,
  source: z.string(),
  expiresAt: DateTimeSchema,
});
export type WeatherData = z.infer<typeof WeatherDataSchema>;

export const WeatherCacheSchema = z.object({
  id: UUIDSchema,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  city: z.string().max(100),
  country: z.string().max(100),
  data: WeatherDataSchema,
  expiresAt: DateTimeSchema,
  createdAt: DateTimeSchema,
});
export type WeatherCache = z.infer<typeof WeatherCacheSchema>;

export const WeatherRequestSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  city: z.string().optional(),
  country: z.string().optional(),
  useCache: z.boolean().default(true),
});
export type WeatherRequest = z.infer<typeof WeatherRequestSchema>;

export const WeatherResponseSchema = z.object({
  data: WeatherDataSchema,
  fromCache: z.boolean(),
});
export type WeatherResponse = z.infer<typeof WeatherResponseSchema>;

export const ClothingRecommendationSchema = z.object({
  layer: z.enum(['base', 'mid', 'outer']),
  items: z.array(z.string()),
  reasoning: z.string(),
});
export type ClothingRecommendation = z.infer<typeof ClothingRecommendationSchema>;

export const WeatherOutfitRecommendationSchema = z.object({
  weatherSummary: z.string(),
  recommendations: z.array(ClothingRecommendationSchema),
  warnings: z.array(z.string()).default([]),
});
export type WeatherOutfitRecommendation = z.infer<typeof WeatherOutfitRecommendationSchema>;