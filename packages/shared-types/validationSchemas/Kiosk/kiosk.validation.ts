import { z } from 'zod';

export const BatchCreateKiosksSchema = z.object({
  count: z.number().int().min(1).max(100), // Max 100 per batch to prevent payload overwhelming
  model: z.string().min(1)
});

export const UpdateKioskStatusSchema = z.object({
  status: z.enum(['AVAILABLE', 'RESERVED', 'ASSIGNED', 'INSTALLED', 'MAINTENANCE', 'RETURNED', 'RETIRED']),
  location: z.string().optional()
});

export const PairDeviceSchema = z.object({
  // Mothership may identify hardware with a UUID, an ADLX machine code, or
  // another stable device identifier. The database stores this as text and
  // the device-sync flow already accepts the same identifier shapes.
  externalDeviceId: z.string().trim().min(1).max(120)
});
