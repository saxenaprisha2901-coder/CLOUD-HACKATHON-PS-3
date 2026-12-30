import { createClient } from '@supabase/supabase-js';
import { APP_CONFIG } from './config.js';

/**
 * Real cloud object storage adapter backed by Supabase Storage.
 * IMPORTANT: No uploaded file is EVER written to the server's local disk.
 * Buffers stream directly from memory to cloud object storage via HTTPS.
 */
export function createSupabaseStorageAdapter() {
  if (!APP_CONFIG.SUPABASE_URL || !APP_CONFIG.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      'Supabase Storage credentials are missing. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment variables.'
    );
  }

  const bucket = APP_CONFIG.SUPABASE_STORAGE_BUCKET;
  const supabase = createClient(
    APP_CONFIG.SUPABASE_URL,
    APP_CONFIG.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );

  return {
    provider: 'supabase-storage',
    bucket,

    async ensureReady() {
      const { data: buckets, error } = await supabase.storage.listBuckets();
      if (error) {
        throw new Error(`Unable to verify Supabase Storage bucket "${bucket}": ${error.message}`);
      }
      const exists = (buckets || []).some((b) => b.name === bucket);
      if (!exists) {
        const { error: createError } = await supabase.storage.createBucket(bucket, {
          public: false,
        });
        if (createError) {
          throw new Error(
            `Bucket "${bucket}" does not exist and could not be created: ${createError.message}`
          );
        }
      }
    },

    async putObject({ objectKey, buffer, mimeType }) {
      const { error } = await supabase.storage
        .from(bucket)
        .upload(objectKey, buffer, {
          contentType: mimeType,
          upsert: false,
        });
      if (error) {
        throw new Error(`Object storage upload failed: ${error.message}`);
      }
      return { objectKey };
    },

    async getObjectBuffer(objectKey) {
      const { data, error } = await supabase.storage
        .from(bucket)
        .download(objectKey);
      if (error || !data) {
        throw new Error(
          `Object storage download failed: ${error?.message || 'Empty response'}`
        );
      }
      const arrayBuffer = await data.arrayBuffer();
      return Buffer.from(arrayBuffer);
    },

    async deleteObject(objectKey) {
      const { error } = await supabase.storage.from(bucket).remove([objectKey]);
      if (error) {
        throw new Error(`Object storage delete failed: ${error.message}`);
      }
    },
  };
}
