import { z } from 'zod';
import { UUIDSchema, DateTimeSchema } from './common';

export const UserRoleSchema = z.enum(['user', 'admin', 'moderator']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserSchema = z.object({
  id: UUIDSchema,
  email: z.string().email(),
  fullName: z.string().min(1).max(100).nullable(),
  avatarUrl: z.string().url().nullable(),
  role: UserRoleSchema.default('user'),
  emailVerified: z.boolean().default(false),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
  lastSignInAt: DateTimeSchema.nullable(),
});
export type User = z.infer<typeof UserSchema>;

export const ProfileSchema = z.object({
  id: UUIDSchema,
  userId: UUIDSchema,
  displayName: z.string().min(1).max(50),
  bio: z.string().max(500).nullable(),
  birthDate: z.string().date().nullable(),
  gender: z.enum(['male', 'female', 'non_binary', 'prefer_not_to_say', 'other']).nullable(),
  heightCm: z.number().int().positive().max(300).nullable(),
  weightKg: z.number().positive().max(500).nullable(),
  defaultCity: z.string().max(100).nullable(),
  defaultCountry: z.string().max(100).nullable().default('Brasil'),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  timezone: z.string().default('America/Sao_Paulo'),
  locale: z.string().default('pt-BR'),
  currency: z.string().default('BRL'),
  units: z.enum(['metric', 'imperial']).default('metric'),
  marketingOptIn: z.boolean().default(false),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type Profile = z.infer<typeof ProfileSchema>;

export const CreateProfileSchema = ProfileSchema.omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateProfile = z.infer<typeof CreateProfileSchema>;

export const UpdateProfileSchema = CreateProfileSchema.partial();
export type UpdateProfile = z.infer<typeof UpdateProfileSchema>;

export const AvatarProfileSchema = z.object({
  bodyShape: z.enum(['neutral', 'masculine', 'feminine']).default('neutral'),
  id: UUIDSchema,
  userId: UUIDSchema,
  name: z.string().min(1).max(50).default('Avatar Principal'),
  isDefault: z.boolean().default(true),
  baseModelId: z.string().max(100),
  bodyType: z.enum(['slim', 'average', 'athletic', 'curvy', 'plus']).default('average'),
  heightCm: z.number().int().positive().max(300),
  weightKg: z.number().positive().max(500),
  shouldersCm: z.number().positive().max(100).nullable(),
  chestCm: z.number().positive().max(200).nullable(),
  waistCm: z.number().positive().max(200).nullable(),
  hipsCm: z.number().positive().max(200).nullable(),
  armLengthCm: z.number().positive().max(100).nullable(),
  legLengthCm: z.number().positive().max(120).nullable(),
  bicepCm: z.number().positive().max(60).nullable(),
  thighCm: z.number().positive().max(100).nullable(),
  neckCm: z.number().positive().max(60).nullable(),
  skinTone: z.string().default('#E8C5A0'),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type AvatarProfile = z.infer<typeof AvatarProfileSchema>;

export const CreateAvatarProfileSchema = AvatarProfileSchema.omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateAvatarProfile = z.infer<typeof CreateAvatarProfileSchema>;

export const UpdateAvatarProfileSchema = CreateAvatarProfileSchema.partial();
export type UpdateAvatarProfile = z.infer<typeof UpdateAvatarProfileSchema>;

export const StylePreferencesSchema = z.object({
  id: UUIDSchema,
  userId: UUIDSchema,
  preferredStyles: z.array(z.string()).default([]),
  avoidedStyles: z.array(z.string()).default([]),
  favoriteColors: z.array(z.string()).default([]),
  avoidedColors: z.array(z.string()).default([]),
  comfortPriority: z.number().int().min(1).max(10).default(7),
  formalityPreference: z.number().int().min(1).max(10).default(5),
  preferredOccasions: z.array(z.string()).default([]),
  avoidedOccasions: z.array(z.string()).default([]),
  fitPreference: z.enum(['slim', 'regular', 'loose', 'oversized']).default('regular'),
  layeringPreference: z.enum(['minimal', 'moderate', 'heavy']).default('moderate'),
  accessoryLevel: z.enum(['none', 'minimal', 'moderate', 'statement']).default('moderate'),
  shoePreference: z.enum(['sneakers', 'boots', 'formal', 'sandals', 'mixed']).default('mixed'),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type StylePreferences = z.infer<typeof StylePreferencesSchema>;

export const CreateStylePreferencesSchema = StylePreferencesSchema.omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateStylePreferences = z.infer<typeof CreateStylePreferencesSchema>;

export const UpdateStylePreferencesSchema = CreateStylePreferencesSchema.partial();
export type UpdateStylePreferences = z.infer<typeof UpdateStylePreferencesSchema>;

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int().positive(),
  tokenType: z.string().default('bearer'),
  user: UserSchema,
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
});
export type Login = z.infer<typeof LoginSchema>;

export const RegisterSchema = LoginSchema.extend({
  fullName: z.string().min(1).max(100),
  acceptTerms: z.boolean().refine(v => v === true, 'Você deve aceitar os termos'),
});
export type Register = z.infer<typeof RegisterSchema>;

export const ResetPasswordSchema = z.object({
  email: z.string().email(),
});
export type ResetPassword = z.infer<typeof ResetPasswordSchema>;

export const UpdatePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z.string().min(8).max(128),
  confirmPassword: z.string().min(8).max(128),
}).refine(data => data.newPassword === data.confirmPassword, {
  message: 'As senhas não coincidem',
  path: ['confirmPassword'],
});
export type UpdatePassword = z.infer<typeof UpdatePasswordSchema>;
