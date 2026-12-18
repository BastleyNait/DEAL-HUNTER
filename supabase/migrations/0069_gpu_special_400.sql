-- REVOLT workstations (ESPECIAL GPU) baja de $500 a $400 (gpuSpecial.maxPriceUsd).
-- Lo ya guardado entre $400 y $500 sale del dashboard con este tope.
-- Misma vista que 0066, solo cambia el 500 por 400.
create or replace view public.deals_public as
select item_id, title, price, currency, condition, cpu_match, score,
       is_great_deal, is_priority, has_description, has_battery_info,
       battery_grade, is_auction, has_best_offer, end_date, seller_username,
       seller_feedback_score, seller_feedback_percentage, url, image_url,
       first_seen_at, bid_count, price_checked_at, special_label, special_demoted,
       is_urgent, cosmetic_note, gpu, gpu_design, gpu_special, est_sale_pen
  from public.seen_listings
 where qualified = true
   and is_available
   and (price is null or price <= case when gpu_special then 400
                                       when title ~* '\ythink\s*pad\s*p\d|\yp1[4-7][sv]?\s*(gen|g)\s*\d|\yp1\s*gen\s*\d|\yzbook\y|\yprecision\y' then 260
                                       when is_high_spec or is_urgent
                                         or cpu_match in ('Intel i7 12th gen', 'Intel Core Ultra 9', 'Intel Core Ultra 7',
                                                          'Intel i7 14th gen', 'Intel i7 13th gen', 'AMD Ryzen AI', 'AMD Ryzen 7 8000')
                                         or title ~* '\ythink\s*pad\s*x1|\yx1\s*(carbon|yoga|nano|extreme|titanium|tablet)\y|\yyoga\s*x1\y' then 250
                                       else 220 end);

grant select on public.deals_public to anon, authenticated;
