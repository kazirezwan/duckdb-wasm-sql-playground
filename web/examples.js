export const EXAMPLES = [
  { title: "Monthly revenue with month-over-month growth (window LAG)", sql: `with monthly as (
  select date_trunc('month', order_ts) as month, sum(revenue) as revenue
  from retail_orders
  where status = 'completed'
  group by 1
)
select month,
       round(revenue, 2) as revenue,
       round(100 * (revenue / lag(revenue) over (order by month) - 1), 1) as mom_growth_pct
from monthly
order by month;` },
  { title: "Top 3 customers per country (QUALIFY)", sql: `select c.country, c.customer_name, round(sum(o.revenue), 2) as revenue,
       row_number() over (partition by c.country order by sum(o.revenue) desc) as rank_in_country
from retail_orders o join retail_customers c using (customer_id)
where o.status = 'completed'
group by c.country, c.customer_name
qualify rank_in_country <= 3
order by country, rank_in_country;` },
  { title: "Signup-cohort retention (customers ordering N months after signup)", sql: `with first as (
  select c.customer_id, date_trunc('month', c.signup_date) as cohort,
         datediff('month', c.signup_date, o.order_ts) as months_after
  from retail_customers c join retail_orders o using (customer_id)
  where o.order_ts >= c.signup_date and c.signup_date >= date '2024-01-01'
)
select cohort,
       count(distinct customer_id) filter (where months_after = 0) as m0,
       count(distinct customer_id) filter (where months_after = 1) as m1,
       count(distinct customer_id) filter (where months_after = 3) as m3,
       count(distinct customer_id) filter (where months_after = 6) as m6
from first group by cohort order by cohort;` },
  { title: "Revenue by category and quarter (PIVOT)", sql: `pivot (
  select p.category, 'Q' || quarter(o.order_ts) || '-' || year(o.order_ts) as qtr, o.revenue
  from retail_orders o join retail_products p using (product_id)
  where o.status = 'completed'
) on qtr using round(sum(revenue)) group by category order by category;` },
  { title: "Return and cancellation rate by category", sql: `select p.category,
       count(*) as order_lines,
       round(100 * avg((status = 'returned')::int), 2) as returned_pct,
       round(100 * avg((status = 'cancelled')::int), 2) as cancelled_pct
from retail_orders o join retail_products p using (product_id)
group by all order by returned_pct desc;` },
  { title: "CO2: Bangladesh vs world per capita since 1990", sql: `select year,
       max(co2_per_capita) filter (where country = 'Bangladesh') as bangladesh_t_per_person,
       max(co2_per_capita) filter (where country = 'World') as world_t_per_person,
       round(max(co2_per_capita) filter (where country = 'World') / max(co2_per_capita) filter (where country = 'Bangladesh'), 1) as world_to_bd_ratio
from owid_co2
where year >= 1990 and country in ('Bangladesh', 'World')
group by year order by year;` },
  { title: "CO2: largest emitters in the latest year and their share", sql: `with latest as (select max(year) as y from owid_co2 where co2 is not null and iso_code is not null)
select country, co2 as co2_mt, round(100 * co2 / sum(co2) over (), 2) as share_of_listed_pct, co2_per_capita
from owid_co2, latest
where year = latest.y and iso_code is not null and length(iso_code) = 3 and co2 is not null
order by co2 desc limit 15;` },
  { title: "Types round-trip check (decimal, date, timestamp, bigint)", sql: `select 12.345::decimal(10,3) as dec, date '2026-12-01' as d, timestamp '2026-12-01 10:30:00' as ts, 9007199254740993::bigint as big, null as nothing;` },
  { title: "CO2: what is in the file? (SUMMARIZE)", sql: `summarize owid_co2;` },
];
