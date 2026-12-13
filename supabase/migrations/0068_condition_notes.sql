-- "Notas del vendedor" de eBay (conditionDescription): ahí avisan "Camera not
-- working", y hasta ahora no se leía. null = guardada antes de esto y todavía
-- sin revisar; '' = revisada y sin notas.
alter table public.seen_listings add column if not exists condition_notes text;

create index if not exists seen_listings_unreviewed_idx
  on public.seen_listings (score desc nulls last)
  where qualified and is_available and condition_notes is null;

create or replace view public.deal_details_public as
select item_id, seller_description, seller_description_html, aspects, additional_images, condition_notes
  from public.seen_listings
 where qualified = true;

grant select on public.deal_details_public to anon, authenticated;
