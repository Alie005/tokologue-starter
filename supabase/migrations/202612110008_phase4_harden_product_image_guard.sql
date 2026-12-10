-- Phase 4 correction: run the product-image guard with definer rights so it
-- can validate the owning product/shop for every caller. RLS WITH CHECK on
-- product_images remains the authorization gate (42501 for non-members);
-- the guard only performs path binding, count, and primary-image checks.

alter function public.guard_product_image() security definer;
