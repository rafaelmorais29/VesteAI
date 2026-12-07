import { z } from 'zod';
import { UUIDSchema, DateTimeSchema } from './common';

export const ShelfSchema = z.object({
  id: UUIDSchema,
  userId: UUIDSchema,
  name: z.string().min(1).max(50),
  description: z.string().max(500).nullable(),
  icon: z.string().max(50).nullable(),
  coverImageUrl: z.string().url().nullable(),
  color: z.string().max(7).default('#6b21a8'),
  isSystem: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  garmentCount: z.number().int().nonnegative().default(0),
  createdAt: DateTimeSchema,
  updatedAt: DateTimeSchema,
});
export type Shelf = z.infer<typeof ShelfSchema>;

export const CreateShelfSchema = ShelfSchema.omit({
  id: true,
  userId: true,
  garmentCount: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateShelf = z.infer<typeof CreateShelfSchema>;

export const UpdateShelfSchema = CreateShelfSchema.partial();
export type UpdateShelf = z.infer<typeof UpdateShelfSchema>;

export const ShelfItemSchema = z.object({
  id: UUIDSchema,
  shelfId: UUIDSchema,
  garmentId: UUIDSchema,
  sortOrder: z.number().int().default(0),
  addedAt: DateTimeSchema,
});
export type ShelfItem = z.infer<typeof ShelfItemSchema>;

export const AddToShelfSchema = z.object({
  garmentIds: z.array(UUIDSchema).min(1),
});
export type AddToShelf = z.infer<typeof AddToShelfSchema>;

export const ReorderShelfItemsSchema = z.object({
  items: z.array(z.object({
    garmentId: UUIDSchema,
    sortOrder: z.number().int(),
  })).min(1),
});
export type ReorderShelfItems = z.infer<typeof ReorderShelfItemsSchema>;

export const SystemShelves = [
  { name: 'Todas as Peças', icon: 'shirt', color: '#6b21a8', isSystem: true },
  { name: 'Favoritos', icon: 'heart', color: '#ec4899', isSystem: true },
  { name: 'Para Lavar', icon: 'droplets', color: '#3b82f6', isSystem: true },
  { name: 'Para Consertar', icon: 'wrench', color: '#f59e0b', isSystem: true },
  { name: 'Doar/Vender', icon: 'recycle', color: '#10b981', isSystem: true },
] as const;