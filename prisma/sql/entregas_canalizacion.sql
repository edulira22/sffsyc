-- =============================================================================
--  Entregas: a quién se canaliza cada solicitud (DIF Municipal, Desarrollo
--  Humano o "por revisar"). Aditivo; la tabla ya tiene RLS activo.
-- =============================================================================

ALTER TABLE public.entregas_solicitudes
  ADD COLUMN IF NOT EXISTS canalizacion TEXT NOT NULL DEFAULT 'por_revisar';
