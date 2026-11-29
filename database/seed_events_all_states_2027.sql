-- =============================================================================
-- ConcertShield – Seed sự kiện đủ 4 trạng thái bán vé (tái sử dụng được)
-- Target database : event_db
-- Encoding        : UTF-8
-- Idempotent      : ON CONFLICT (slug) DO UPDATE → chạy nhiều lần an toàn
-- Organizer       : user_id = 3 (tài khoản organizer mặc định trong seed_sample_users.sql)
-- Reviewed by     : user_id = 1 (Admin)
-- =============================================================================
-- TRẠNG THÁI BÁN VÉ (dựa vào sales_starts_at / sales_ends_at / sold_quantity):
--   A. Sắp mở bán    – sales_starts_at trong tương lai, sold_quantity = 0
--   B. Đang mở bán   – sales_starts_at < NOW() < sales_ends_at, sold_quantity < quantity
--   C. Đã bán xong   – sold_quantity = quantity (hết vé)
--   D. Đã kết thúc   – sales_ends_at < NOW() hoặc event đã qua
-- =============================================================================
BEGIN;
SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh';

CREATE TEMP TABLE _new_events(slug text PRIMARY KEY, event_id int) ON COMMIT DROP;

-- ============================================================
-- BƯỚC 1: INSERT / UPSERT các sự kiện
-- ============================================================
INSERT INTO events (
  organizer_id, category_id,
  title, slug, short_description, description,
  poster_url, poster_public_id, banner_url, banner_public_id,
  location_name, address, city,
  starts_at, ends_at, timezone,
  has_seating_chart, seating_mode, requires_virtual_queue,
  status, is_featured,
  total_tickets, sold_tickets,
  min_tickets_per_account, max_tickets_per_account,
  meta_title, meta_description,
  compliance_status, compliance_version, compliance_reviewed_version,
  submitted_at, approved_at, published_at,
  created_by, updated_by
)
VALUES

-- ----------------------------------------------------------------
-- A. SẮP MỞ BÁN (Upcoming / On Sale Soon)
--    sales_starts_at = NOW() + 7 ngày → chưa thể mua
--    Hiển thị countdown "Mở bán lúc ..."
-- ----------------------------------------------------------------
(3, 1,
 'SOOBIN – The Last Dance Concert 2027',
 'demo-soobin-last-dance-2027',
 'Đêm nhạc kép tràn đầy cảm xúc – SOOBIN hát lại toàn bộ album "HOÀNG".',
 E'🎤 Lần đầu tiên SOOBIN biểu diễn LIVE toàn bộ album HOÀNG.\n\n'
 E'📅 Ngày 25/03/2027 | 🏟 Nhà thi đấu Phú Thọ, TP. HCM\n\n'
 E'🎫 Mở bán vé lúc 10:00 ngày ' || TO_CHAR(NOW() + INTERVAL '7 days', 'DD/MM/YYYY') || E'.\n\n'
 E'Quy định: vé điện tử QR động, giới hạn 4 vé/tài khoản.',
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453849/concertshield/events/56/poster/images_f40e90.jpg',
 NULL,
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453857/concertshield/events/56/banner/cab14ea1c48446455039a912cc135fdf_wvvfml.webp',
 NULL,
 'Nhà thi đấu Phú Thọ',
 '1 Lữ Gia, Phường 15, Quận 11',
 'Hồ Chí Minh',
 '2027-03-25 19:00:00+07'::timestamptz,
 '2027-03-25 23:00:00+07'::timestamptz,
 'SE Asia Standard Time',
 false, 'GeneralAdmission', false,
 'Published', true,
 400, 0,
 1, 4,
 'SOOBIN The Last Dance 2027', 'ConcertShield · Mở bán ' || TO_CHAR(NOW() + INTERVAL '7 days', 'DD/MM/YYYY'),
 'Approved', 1, 1,
 NOW(), NOW(), NOW(),
 3, 3
),

-- ----------------------------------------------------------------
-- B. ĐANG MỞ BÁN (On Sale – còn vé)
--    sales_starts_at = NOW() - 3 ngày
--    sales_ends_at   = sự kiện - 2 giờ
--    sold_quantity < quantity
-- ----------------------------------------------------------------
(3, 1,
 'HIEUTHUHAI – CỬU LONG CONCERT 2027',
 'demo-hieuthuhai-cuu-long-2027',
 'Rap show kép lớn nhất của HIEUTHUHAI tại Cần Thơ.',
 E'🎤 HIEUTHUHAI mang CỬU LONG CONCERT đến Cần Thơ – lần đầu tiên!\n\n'
 E'📅 Ngày 12/04/2027 | 🏟 Sân vận động Cần Thơ\n\n'
 E'🎫 Đang mở bán – còn vé, nhanh tay!\n\n'
 E'Giới hạn 4 vé/tài khoản. Vé điện tử QR động – không chấp nhận ảnh chụp màn hình.',
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453849/concertshield/events/56/poster/images_f40e90.jpg',
 NULL,
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453857/concertshield/events/56/banner/cab14ea1c48446455039a912cc135fdf_wvvfml.webp',
 NULL,
 'Sân vận động Cần Thơ',
 'Đường 3/2, Phường Xuân Khánh, Quận Ninh Kiều',
 'Cần Thơ',
 '2027-04-12 19:00:00+07'::timestamptz,
 '2027-04-12 23:00:00+07'::timestamptz,
 'SE Asia Standard Time',
 false, 'GeneralAdmission', false,
 'Published', true,
 300, 180,
 1, 4,
 'HIEUTHUHAI Cửu Long 2027', 'ConcertShield · Đang mở bán',
 'Approved', 1, 1,
 NOW(), NOW(), NOW(),
 3, 3
),

-- ----------------------------------------------------------------
-- C. ĐÃ BÁN HẾT VÉ (Sold Out)
--    sold_quantity = quantity cho tất cả ticket types
-- ----------------------------------------------------------------
(3, 1,
 'MONO – 8LACK MOON Concert 2027',
 'demo-mono-8lack-moon-2027',
 'MONO ra mắt album 8LACK MOON bằng đêm concert hoành tráng – ĐÃ HẾT VÉ.',
 E'🎤 MONO biểu diễn toàn bộ album 8LACK MOON lần đầu tiên.\n\n'
 E'📅 Ngày 05/05/2027 | 🏟 Vạn Phúc City, TP. HCM\n\n'
 E'⚠️ SOLD OUT – Toàn bộ hạng vé đã được đặt hết.\n\n'
 E'Vé không có giá trị hoàn trả sau khi mua. Vé điện tử QR động.',
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453849/concertshield/events/56/poster/images_f40e90.jpg',
 NULL,
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453857/concertshield/events/56/banner/cab14ea1c48446455039a912cc135fdf_wvvfml.webp',
 NULL,
 'Vạn Phúc City Outdoor Stage',
 'Khu đô thị Vạn Phúc, Phường Hiệp Bình Phước, TP. Thủ Đức',
 'Hồ Chí Minh',
 '2027-05-05 19:00:00+07'::timestamptz,
 '2027-05-05 23:00:00+07'::timestamptz,
 'SE Asia Standard Time',
 false, 'StandingZones', true,
 'Published', true,
 500, 500,
 1, 4,
 'MONO 8LACK MOON Concert 2027', 'ConcertShield · Sold Out',
 'Approved', 1, 1,
 NOW(), NOW(), NOW(),
 3, 3
),

-- ----------------------------------------------------------------
-- D. ĐÃ KẾT THÚC BÁN VÉ / DIỄN RA RỒI (Ended)
--    Event đã qua → starts_at trong quá khứ, status vẫn Published
--    Cho phép demo refund / return flow
-- ----------------------------------------------------------------
(3, 1,
 'tlinh – NO RULES No.2 Concert 2026',
 'demo-tlinh-no-rules-2026',
 'Đêm nhạc tlinh – NO RULES No.2 đã diễn ra tháng 12/2026.',
 E'🎤 tlinh với show NO RULES No.2 – vibes underground cực cháy.\n\n'
 E'📅 Ngày 20/12/2026 (đã kết thúc) | 🏟 Nhà hát Hòa Bình, TP. HCM\n\n'
 E'ℹ️ Sự kiện đã kết thúc. Khách hàng đã mua vé có thể xem lại trạng thái hoàn vé tại Vé của tôi.\n\n'
 E'Mọi yêu cầu hoàn vé vui lòng thực hiện theo chính sách hoàn vé của ban tổ chức.',
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453849/concertshield/events/56/poster/images_f40e90.jpg',
 NULL,
 'https://res.cloudinary.com/pzccgu3t/image/upload/v1794453857/concertshield/events/56/banner/cab14ea1c48446455039a912cc135fdf_wvvfml.webp',
 NULL,
 'Nhà hát Hòa Bình',
 '240 đường 3/2, Phường Hòa Hưng, Quận 10',
 'Hồ Chí Minh',
 '2026-12-20 19:00:00+07'::timestamptz,
 '2026-12-20 23:00:00+07'::timestamptz,
 'SE Asia Standard Time',
 false, 'GeneralAdmission', false,
 'Published', false,
 200, 160,
 1, 4,
 'tlinh NO RULES No.2 2026', 'ConcertShield · Đã kết thúc',
 'Approved', 1, 1,
 NOW() - INTERVAL '60 days',
 NOW() - INTERVAL '60 days',
 NOW() - INTERVAL '60 days',
 3, 3
)

ON CONFLICT (slug) WHERE is_deleted = false DO UPDATE SET
  title                     = EXCLUDED.title,
  short_description         = EXCLUDED.short_description,
  description               = EXCLUDED.description,
  poster_url                = EXCLUDED.poster_url,
  banner_url                = EXCLUDED.banner_url,
  location_name             = EXCLUDED.location_name,
  address                   = EXCLUDED.address,
  city                      = EXCLUDED.city,
  starts_at                 = EXCLUDED.starts_at,
  ends_at                   = EXCLUDED.ends_at,
  has_seating_chart         = EXCLUDED.has_seating_chart,
  seating_mode              = EXCLUDED.seating_mode,
  requires_virtual_queue    = EXCLUDED.requires_virtual_queue,
  status                    = EXCLUDED.status,
  is_featured               = EXCLUDED.is_featured,
  total_tickets             = EXCLUDED.total_tickets,
  sold_tickets              = EXCLUDED.sold_tickets,
  min_tickets_per_account   = EXCLUDED.min_tickets_per_account,
  max_tickets_per_account   = EXCLUDED.max_tickets_per_account,
  meta_title                = EXCLUDED.meta_title,
  meta_description          = EXCLUDED.meta_description,
  compliance_status         = EXCLUDED.compliance_status,
  compliance_version        = EXCLUDED.compliance_version,
  compliance_reviewed_version = EXCLUDED.compliance_reviewed_version,
  updated_at                = NOW();

-- Lấy event_id vừa insert vào bảng tạm
INSERT INTO _new_events
SELECT slug, event_id FROM events
WHERE slug IN (
  'demo-soobin-last-dance-2027',
  'demo-hieuthuhai-cuu-long-2027',
  'demo-mono-8lack-moon-2027',
  'demo-tlinh-no-rules-2026'
);

-- ============================================================
-- BƯỚC 2: Dọn dữ liệu con cũ (idempotent)
-- ============================================================
DELETE FROM ticket_types  t USING _new_events e WHERE t.event_id = e.event_id;
DELETE FROM refund_policies r USING _new_events e WHERE r.event_id = e.event_id;
DELETE FROM event_images  i USING _new_events e WHERE i.event_id = e.event_id;

-- ============================================================
-- BƯỚC 3: Ảnh sự kiện (dùng lại URL Cloudinary từ event #56)
-- ============================================================
INSERT INTO event_images (event_id, image_url, public_id, sort_order, is_main)
SELECT
  e.event_id,
  x.url,
  NULL,
  x.sort_order,
  x.is_main
FROM _new_events e
CROSS JOIN LATERAL (VALUES
  ('https://res.cloudinary.com/pzccgu3t/image/upload/v1794453973/concertshield/events/56/0c7d532ef714a5c9c921cfaff8b3b947_hf6n85.png', 1, true),
  ('https://res.cloudinary.com/pzccgu3t/image/upload/v1794453975/concertshield/events/56/3e72c1356dfd20c05310d0310c2616a1_as4goi.png', 2, false),
  ('https://res.cloudinary.com/pzccgu3t/image/upload/v1794453976/concertshield/events/56/3e4401c1f6c0f74f9b07a87ae86b1a60_ke79ds.png', 3, false)
) x(url, sort_order, is_main);

-- ============================================================
-- BƯỚC 4: Ticket types với sales_starts_at / sales_ends_at
--         phù hợp từng trạng thái
-- ============================================================

-- ── A. SẮP MỞ BÁN (mở bán sau 7 ngày) ──────────────────────
INSERT INTO ticket_types (
  event_id, type_name, description, price, original_price,
  quantity, sold_quantity, min_per_order, max_per_order,
  color_code, sort_order, status, sales_starts_at, sales_ends_at
)
SELECT e.event_id, v.*
FROM _new_events e
CROSS JOIN LATERAL (VALUES
  ('GA Standing',  'Khu vực standing tổng',          450000::bigint, NULL::bigint, 200, 0, 1, 4, '#64748b', 1, 'Active',
   (NOW() + INTERVAL '7 days')::timestamptz,
   '2027-03-25 17:00:00+07'::timestamptz),
  ('Fanzone',      'Standing gần sân khấu, kit fan',  850000::bigint, NULL,         100, 0, 1, 4, '#ec4899', 2, 'Active',
   (NOW() + INTERVAL '7 days')::timestamptz,
   '2027-03-25 17:00:00+07'::timestamptz),
  ('VIP',          'Khu vực VIP ngồi – hàng đầu',   1500000::bigint, NULL,          60, 0, 1, 4, '#7c3aed', 3, 'Active',
   (NOW() + INTERVAL '7 days')::timestamptz,
   '2027-03-25 17:00:00+07'::timestamptz),
  ('SVIP',         'Super VIP – gặp gỡ nghệ sĩ',    2800000::bigint, NULL,          40, 0, 1, 2, '#f59e0b', 4, 'Active',
   (NOW() + INTERVAL '7 days')::timestamptz,
   '2027-03-25 17:00:00+07'::timestamptz)
) v (type_name, description, price, original_price, quantity, sold_quantity,
     min_per_order, max_per_order, color_code, sort_order, status,
     sales_starts_at, sales_ends_at)
WHERE e.slug = 'demo-soobin-last-dance-2027';

-- ── B. ĐANG MỞ BÁN (đã mở 3 ngày trước, còn vé) ────────────
INSERT INTO ticket_types (
  event_id, type_name, description, price, original_price,
  quantity, sold_quantity, min_per_order, max_per_order,
  color_code, sort_order, status, sales_starts_at, sales_ends_at
)
SELECT e.event_id, v.*
FROM _new_events e
CROSS JOIN LATERAL (VALUES
  ('GA Standing',  'Khu vực standing',                380000::bigint, NULL::bigint,  120, 90, 1, 4, '#64748b', 1, 'Active',
   (NOW() - INTERVAL '3 days')::timestamptz,
   '2027-04-12 17:00:00+07'::timestamptz),
  ('Fanzone',      'Standing fan zone – còn ít vé',   680000::bigint, NULL,           80, 60, 1, 4, '#ec4899', 2, 'Active',
   (NOW() - INTERVAL '3 days')::timestamptz,
   '2027-04-12 17:00:00+07'::timestamptz),
  ('VIP',          'Khu vực VIP ngồi',               1200000::bigint, NULL,           60, 20, 1, 4, '#7c3aed', 3, 'Active',
   (NOW() - INTERVAL '3 days')::timestamptz,
   '2027-04-12 17:00:00+07'::timestamptz),
  ('SVIP',         'Super VIP Meet & Greet',          2200000::bigint, NULL,           40, 10, 1, 2, '#f59e0b', 4, 'Active',
   (NOW() - INTERVAL '3 days')::timestamptz,
   '2027-04-12 17:00:00+07'::timestamptz)
) v (type_name, description, price, original_price, quantity, sold_quantity,
     min_per_order, max_per_order, color_code, sort_order, status,
     sales_starts_at, sales_ends_at)
WHERE e.slug = 'demo-hieuthuhai-cuu-long-2027';

-- ── C. ĐÃ BÁN HẾT (sold_quantity = quantity) ────────────────
INSERT INTO ticket_types (
  event_id, type_name, description, price, original_price,
  quantity, sold_quantity, min_per_order, max_per_order,
  color_code, sort_order, status, sales_starts_at, sales_ends_at
)
SELECT e.event_id, v.*
FROM _new_events e
CROSS JOIN LATERAL (VALUES
  ('GA Standing',  'Khu vực standing',                500000::bigint, NULL::bigint,  200, 200, 1, 4, '#64748b', 1, 'SoldOut',
   (NOW() - INTERVAL '14 days')::timestamptz,
   '2027-05-05 17:00:00+07'::timestamptz),
  ('Fanzone',      'Fan zone cực cháy',               900000::bigint, NULL,          100, 100, 1, 4, '#ec4899', 2, 'SoldOut',
   (NOW() - INTERVAL '14 days')::timestamptz,
   '2027-05-05 17:00:00+07'::timestamptz),
  ('VIP',          'VIP ngồi hàng đầu',              1600000::bigint, NULL,          100, 100, 1, 4, '#7c3aed', 3, 'SoldOut',
   (NOW() - INTERVAL '14 days')::timestamptz,
   '2027-05-05 17:00:00+07'::timestamptz),
  ('SVIP',         'Super VIP Backstage Pass',        3500000::bigint, NULL,          100, 100, 1, 2, '#f59e0b', 4, 'SoldOut',
   (NOW() - INTERVAL '14 days')::timestamptz,
   '2027-05-05 17:00:00+07'::timestamptz)
) v (type_name, description, price, original_price, quantity, sold_quantity,
     min_per_order, max_per_order, color_code, sort_order, status,
     sales_starts_at, sales_ends_at)
WHERE e.slug = 'demo-mono-8lack-moon-2027';

-- ── D. ĐÃ KẾT THÚC (sự kiện đã qua tháng 12/2026) ──────────
INSERT INTO ticket_types (
  event_id, type_name, description, price, original_price,
  quantity, sold_quantity, min_per_order, max_per_order,
  color_code, sort_order, status, sales_starts_at, sales_ends_at
)
SELECT e.event_id, v.*
FROM _new_events e
CROSS JOIN LATERAL (VALUES
  ('GA Standing',  'Khu vực standing',                350000::bigint, NULL::bigint,   120, 100, 1, 4, '#64748b', 1, 'Ended',
   (NOW() - INTERVAL '75 days')::timestamptz,
   '2026-12-20 17:00:00+07'::timestamptz),
  ('Fanzone',      'Standing fan zone',               650000::bigint, NULL,            50,  40, 1, 4, '#ec4899', 2, 'Ended',
   (NOW() - INTERVAL '75 days')::timestamptz,
   '2026-12-20 17:00:00+07'::timestamptz),
  ('VIP',          'VIP ngồi – hàng đầu',           1100000::bigint, NULL,            30,  20, 1, 4, '#7c3aed', 3, 'Ended',
   (NOW() - INTERVAL '75 days')::timestamptz,
   '2026-12-20 17:00:00+07'::timestamptz)
) v (type_name, description, price, original_price, quantity, sold_quantity,
     min_per_order, max_per_order, color_code, sort_order, status,
     sales_starts_at, sales_ends_at)
WHERE e.slug = 'demo-tlinh-no-rules-2026';

-- ============================================================
-- BƯỚC 5: Chính sách hoàn vé (bắt buộc để sự kiện Published hợp lệ)
-- ============================================================
INSERT INTO refund_policies (
  event_id, policy_name, description,
  deadline_before_event_hours, refund_percent,
  requires_organizer_approval, is_active
)
SELECT e.event_id, v.*
FROM _new_events e
CROSS JOIN LATERAL (VALUES
  ('Chính sách hoàn vé 70%',
   'Hoàn 70% giá vé nếu yêu cầu trước 48 tiếng. Phí xử lý 30%.',
   48, 70, true, true)
) v (policy_name, description, deadline_before_event_hours,
     refund_percent, requires_organizer_approval, is_active);

-- ============================================================
-- BƯỚC 6: Đồng bộ total_tickets từ ticket_types
-- ============================================================
UPDATE events e
SET total_tickets = (
  SELECT COALESCE(SUM(t.quantity), 0)
  FROM ticket_types t
  WHERE t.event_id = e.event_id AND NOT t.is_deleted
),
sold_tickets = (
  SELECT COALESCE(SUM(t.sold_quantity), 0)
  FROM ticket_types t
  WHERE t.event_id = e.event_id AND NOT t.is_deleted
),
updated_at = NOW()
WHERE e.event_id IN (SELECT event_id FROM _new_events);

-- ============================================================
-- BƯỚC 7: Kiểm tra kết quả
-- ============================================================
SELECT
  e.event_id,
  e.slug,
  LEFT(e.title, 45) AS title,
  e.status,
  e.total_tickets,
  e.sold_tickets,
  e.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS starts_at_hcm,
  COUNT(DISTINCT t.ticket_type_id) AS ticket_types,
  MIN(t.sales_starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh') AS sale_opens,
  MAX(t.sales_ends_at   AT TIME ZONE 'Asia/Ho_Chi_Minh') AS sale_closes,
  CASE
    WHEN MIN(t.sales_starts_at) > NOW()                       THEN 'SẮP MỞ BÁN'
    WHEN MAX(t.sold_quantity) = MAX(t.quantity)
         AND MAX(t.quantity) > 0                              THEN 'ĐÃ BÁN HẾT'
    WHEN e.ends_at < NOW()                                    THEN 'ĐÃ KẾT THÚC'
    WHEN MIN(t.sales_starts_at) <= NOW()
         AND MAX(t.sales_ends_at) >= NOW()                    THEN 'ĐANG MỞ BÁN'
    ELSE '?'
  END AS trang_thai_ban_ve
FROM events e
JOIN _new_events n ON n.event_id = e.event_id
LEFT JOIN ticket_types t ON t.event_id = e.event_id AND NOT t.is_deleted
GROUP BY e.event_id, e.slug, e.title, e.status, e.total_tickets, e.sold_tickets, e.starts_at, e.ends_at
ORDER BY e.event_id;

COMMIT;
