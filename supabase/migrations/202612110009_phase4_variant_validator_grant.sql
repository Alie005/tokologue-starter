-- Phase 4 correction: the product_variants attributes CHECK constraint calls
-- validate_variant_attributes as the inserting user, so authenticated sellers
-- need EXECUTE on the pure validator. It performs no data access.

grant execute on function public.validate_variant_attributes(jsonb) to authenticated;
