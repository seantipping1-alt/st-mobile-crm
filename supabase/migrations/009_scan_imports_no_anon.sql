-- 009: Remove anonymous read on the scan-imports storage bucket (security finding, 2026-11-18 baseline).
-- Bucket is already private. Only server functions touch it (gmail-scan-import uploads,
-- attach-scan downloads), and both use the service role, which bypasses RLS.
-- Rollback:
--   create policy "Anon can read scan-imports" on storage.objects for select to anon
--     using (bucket_id = 'scan-imports');
drop policy if exists "Anon can read scan-imports" on storage.objects;
