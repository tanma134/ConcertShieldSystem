-- 5 tai khoan test rieng cho risk/fraud. Chay 1 lan tren dev.
-- Password "123456789" da hash BCrypt. Sau khi chay, duyet KYC Passed bang admin.
INSERT INTO users (email, password_hash, full_name, phone_number, is_verified, ekyc_status, is_active, auth_provider, has_password)
VALUES
  ('risktest1@test.local', '$2b$12$NXcg6m2qAIdvKatW/RVHteS2lS/ofAdkvJTnODh5bmeXFub2CtUZm', 'Risk Test 1', '0905000001', true, 'NotSubmitted', true, 'local', true),
  ('risktest2@test.local', '$2b$12$NXcg6m2qAIdvKatW/RVHteS2lS/ofAdkvJTnODh5bmeXFub2CtUZm', 'Risk Test 2', '0905000002', true, 'NotSubmitted', true, 'local', true),
  ('risktest3@test.local', '$2b$12$NXcg6m2qAIdvKatW/RVHteS2lS/ofAdkvJTnODh5bmeXFub2CtUZm', 'Risk Test 3', '0905000003', true, 'NotSubmitted', true, 'local', true),
  ('risktest4@test.local', '$2b$12$NXcg6m2qAIdvKatW/RVHteS2lS/ofAdkvJTnODh5bmeXFub2CtUZm', 'Risk Test 4', '0905000004', true, 'NotSubmitted', true, 'local', true),
  ('risktest5@test.local', '$2b$12$NXcg6m2qAIdvKatW/RVHteS2lS/ofAdkvJTnODh5bmeXFub2CtUZm', 'Risk Test 5', '0905000005', true, 'NotSubmitted', true, 'local', true)
ON CONFLICT (email) DO NOTHING;

-- Gan role Customer cho 5 user (role_id Customer = 3 theo DB hien tai).
INSERT INTO user_roles (user_id, role_id)
SELECT u.user_id, 3 FROM users u
WHERE u.email IN ('risktest1@test.local','risktest2@test.local','risktest3@test.local','risktest4@test.local','risktest5@test.local')
ON CONFLICT DO NOTHING;

SELECT user_id, email, ekyc_status FROM users
WHERE email LIKE 'risktest%@test.local' ORDER BY user_id;
