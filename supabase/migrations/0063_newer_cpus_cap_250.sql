-- CPUs más nuevas (13.ª/14.ª, Core Ultra 7/9, Ryzen AI, Ryzen 7 8000) hasta
-- $250 como la i7 12.ª (cpuPriceCaps en default-config.ts), y las ThinkPad
-- P16/P16s en el tramo de estación de trabajo ($260), igual que
-- WORKSTATION_TITLE_PATTERN. Sin esto calificaban y se avisaban, pero el
-- dashboard las escondía por pasar de $220.

create or replace view public.deals_public as
select item_id, title, price, currency, condition, cpu_match, score,
       is_great_deal, is_priority, has_description, has_battery_info,
       battery_grade, is_auction, has_best_offer, end_date, seller_username,
       seller_feedback_score, seller_feedback_percentage, url, image_url,
       first_seen_at, bid_count, price_checked_at, special_label, special_demoted,
       is_urgent, cosmetic_note, gpu, gpu_design, gpu_special
  from public.seen_listings
 where qualified = true
   and is_available
   and (price is null or price <= case when gpu_special then 500
                                       when title ~* '\ythink\s*pad\s*p\d|\yp1[4-7][sv]?\s*(gen|g)\s*\d|\yp1\s*gen\s*\d|\yzbook\y|\yprecision\y' then 260
                                       when is_high_spec or is_urgent
                                         or cpu_match in ('Intel i7 12th gen', 'Intel Core Ultra 9', 'Intel Core Ultra 7',
                                                          'Intel i7 14th gen', 'Intel i7 13th gen', 'AMD Ryzen AI', 'AMD Ryzen 7 8000')
                                         or title ~* '\ythink\s*pad\s*x1|\yx1\s*(carbon|yoga|nano|extreme|titanium|tablet)\y|\yyoga\s*x1\y' then 250
                                       else 220 end);

grant select on public.deals_public to anon, authenticated;
