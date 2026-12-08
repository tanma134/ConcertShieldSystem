# UC_18.1 và UC_18.2: Dashboard cảnh báo gian lận và xem chi tiết

> Tài liệu đọc code cho hai chức năng **View Fraud Alert Dashboard** và **View Fraud Alert Details**. Bao gồm luồng tạo cảnh báo, phát hiện bot/gian lận, luật hard rule, cách tính điểm, ngưỡng Low/Medium/High/Critical, quyền Admin/Staff và xử lý block/restore.
>
> Nội dung dưới đây mô tả source hiện có. Điểm của từng rule không nằm trong detector: chúng được đọc từ bảng `system_parameters` qua `risk.rule.<CODE>`. **Phần 4.2 và Phần 6 ghi điểm/group/window thật lấy trực tiếp từ PostgreSQL `admin_db` (rule_version v1.159)**, kèm dữ liệu alert/decision đang có trên môi trường dev.

## 1. Hai use case này làm gì?

### UC_18.1: View Fraud Alert Dashboard

Admin xem số lượng cảnh báo theo thời gian, mức độ, loại và trạng thái; lọc danh sách theo Risk Level, Alert Type, Status, User ID và ngày. Dashboard gồm:

- **Summary**: tổng alerts, số alert High/Critical còn mở, số alert trễ SLA, phân bố theo level/type/status.
- **Alert list**: danh sách phân trang, sắp xếp mới nhất trước; mỗi dòng dẫn đến trang chi tiết.
- **SLA**: chỉ High/Critical có trạng thái `Open` hoặc `InReview` mới được xét quá hạn. SLA mặc định là 2 giờ, cấu hình bằng `risk.alert.sla_hours`.

### UC_18.2: View Fraud Alert Details

Admin hoặc Staff mở hồ sơ một alert để xem nguồn cảnh báo, điểm Bot/Fraud, quyết định, rules đã khớp, điểm theo nhóm, trust modifiers, tín hiệu thiếu, thông tin đơn/vé/event và AI summary nếu có.

- Admin xem mọi alert.
- Staff chỉ xem alert được giao cho chính mình. Alert chưa được giao hoặc giao cho Staff khác trả 403.
- Admin có thể tạo block thủ công và restore block. AI summary là gợi ý cho người review, không phải quyết định tự động.

**Phân biệt hai bản ghi:** `fraud_alerts` là hồ sơ/case được tổng hợp; `risk_decision` là từng quyết định cụ thể (BLOCK/HOLD/CHALLENGE), có scope, trạng thái và hạn. Một alert có thể gắn nhiều decision.

## 2. Bản đồ source liên quan

### Frontend

| File | Vai trò |
|---|---|
| `frontend/src/pages/admin/FraudAlertDashboardPage.jsx` | Summary, filter, bảng alert, phân trang và link sang details. |
| `frontend/src/pages/admin/FraudAlertDetailPage.jsx` | Thông tin alert, AI summary, rules/decisions, form block/restore. |
| `frontend/src/pages/admin/fraudRisk.css` | Giao diện cho dashboard/details và risk pages. |
| `frontend/src/pages/admin/frCommon.jsx` | Shell dùng chung cho Admin/Staff, hiển thị level/status, JSON chips và thông báo. |
| `frontend/src/api/riskApi.js` | Gọi summary/list/detail, tạo block/restore; chuẩn hóa ngày `To` về cuối ngày. |
| `frontend/src/api/axiosClient.js` | JWT, risk headers; xử lý 428 challenge và phát lại request sau khi xác minh. |
| `frontend/src/utils/riskSignals.js` | Sinh Session ID, device fingerprint và header `X-Webdriver`, `X-Had-Input`. |
| `frontend/src/components/ChallengeModal.jsx` | CAPTCHA Turnstile / OTP UI cho challenge ở các luồng customer. |
| `frontend/src/routes/AppRoutes.jsx` | Đăng ký route `/admin/fraud-alerts`, `/admin/fraud-alerts/:id`, risk decision/policy/blocks/cases. |
| `frontend/src/pages/admin/AdminShell.jsx` | Điều hướng menu Fraud Alerts, Fraud Cases, Risk Blocks, Appeals, Risk Policy; Staff bị giới hạn menu. |

### AdminAPI và database

| File | Vai trò |
|---|---|
| `backend/AdminAPI/Controllers/FraudAlertAdminController.cs` | GET summary/list/detail và POST AI summary; policy/role authorization. |
| `backend/AdminAPI/Services/Risks/FraudAlertService.cs` | Nghiệp vụ ingest, tính score/decision, tạo alert/decision, lấy summary/detail, block/restore. |
| `backend/AdminAPI/Services/Risks/RiskScoreCalculator.cs` | Dedup rules, tính điểm, chọn level/action/scope, hard rule và escalation. |
| `backend/AdminAPI/Services/Risks/RiskConfig.cs` | Giá trị mặc định, parser cho config/rule và fallback threshold. |
| `backend/AdminAPI/Services/Risks/RiskConfigProvider.cs` | Đọc `system_parameters`, cache cấu hình 60 giây. |
| `backend/AdminAPI/Services/Risks/RiskPolicyService.cs` | Đọc/cập nhật policy, validate, bump rule version và invalidate cache. |
| `backend/AdminAPI/Services/Risks/FraudCaseService.cs` | Assign case, Staff đề xuất outcome, Admin resolve case. |
| `backend/AdminAPI/Services/Risks/AiAnalysisService.cs` | Tạo/validate AI summary từ dữ liệu alert/decision, chỉ mang tính tham khảo. |
| `backend/AdminAPI/Services/Risks/RiskSupport.cs` | Mask IP/session/device; dựng nội dung notification. |
| `backend/AdminAPI/Services/Risks/RiskMaintenanceWorker.cs` | Hết hạn block, unblock vé và giao notification. |
| `backend/AdminAPI/Controllers/InternalFraudAlertController.cs` | Endpoint nội bộ ingest, bảo vệ bằng `X-Internal-Api-Key`. |
| `backend/AdminAPI/Controllers/InternalRiskCheckController.cs` | Endpoint nội bộ kiểm tra block/blacklist trước request. |
| `backend/AdminAPI/Controllers/RiskBlockAdminController.cs` | Tìm, tạo block thủ công, restore block. |
| `backend/AdminAPI/Controllers/FraudCaseAdminController.cs` | Queue, assign, recommend, resolve và ghi audit. |
| `backend/AdminAPI/Controllers/RiskPolicyAdminController.cs` | GET/PUT policy và ghi audit. |
| `backend/AdminAPI/Repositories/FraudAlertRepository.cs` | Summary, filter, paging, truy vấn alert/case. |
| `backend/AdminAPI/Repositories/RiskDecisionRepository.cs` | Đọc decisions, kiểm tra active block, đếm escalation và truy vấn expiry. |
| `backend/AdminAPI/Models/FraudAlert.cs`, `RiskDecision.cs` | Ánh xạ `fraud_alerts`, `risk_decision`. |
| `backend/AdminAPI/DTOs/RiskDTOs.cs` | Contract request/response cho ingest, summary, alert detail, decision, block. |
| `backend/AdminAPI/Data/AdminDbContext.cs` | EF Core mapping/index/foreign key cho risk entities. |
| `backend/AdminAPI/Program.cs` | JWT, authorization policies, DI, worker và schema/index setup. |

### Các service tạo tín hiệu đưa vào Risk Engine

| File | Vai trò |
|---|---|
| `backend/AuthenticationAPI/Risk/AuthRiskService.cs` | Rule đăng ký/login như BOT_S02, FRD_A02; gọi RiskGuard. |
| `backend/AuthenticationAPI/Risk/BotRuleDetector.cs` | Phát hiện bot theo header, environment, hành vi và request velocity. |
| `backend/AuthenticationAPI/Risk/RiskGuard.cs`, `RiskClient.cs`, `RiskModels.cs`, `RiskRequestContext.cs`, `SlidingCounter.cs` | Pre-check block, gửi rule hit sang AdminAPI, đọc kết quả; timeout/fail-open. |
| `backend/TicketAPI/Risk/TicketRiskService.cs` | Rule vé/đơn/return như FRD_T01/T02/T03, FRD_A01, TRU_01, BOT_B01/BOT_V02. |
| `backend/TicketAPI/Risk/BotRuleDetector.cs` | Rule bot theo request/header/velocity khi hold/order. |
| `backend/TicketAPI/Risk/RiskGuard.cs`, `RiskClient.cs`, `RiskModels.cs`, `RiskRequestContext.cs`, `SlidingCounter.cs` | Gắn signals, check eKYC/block, ingest và áp dụng verdict. |
| `backend/PaymentAPI/Risk/PaymentRiskService.cs` | FRD_P01 sau nhiều payment fail; ingest vào AdminAPI. |
| `backend/PaymentAPI/Risk/RiskGuard.cs`, `RiskClient.cs`, `RiskModels.cs`, `RiskRequestContext.cs`, `BotRuleDetector.cs`, `SlidingCounter.cs` | Hạ tầng risk ở PaymentAPI; không phải mọi rule trong danh sách đều được triển khai. |

**Test liên quan:** `backend/AdminAPI.UnitTests/RiskScoreCalculatorTests.cs`, các test `*RiskServiceTests.cs`, `BotRuleDetectorTests.cs`, `RiskGuardTests.cs` và `frontend/tests/alert/*`, `frontend/tests/risk/*`.

## 3. Luồng nghiệp vụ từ request đến màn hình

```mermaid
sequenceDiagram
    participant FE as Frontend/customer request
    participant API as Auth/Ticket/Payment API
    participant DET as Risk detector/service
    participant ADM as AdminAPI Ingest
    participant DB as Admin DB
    participant UI as Admin dashboard/details

    FE->>API: Login/register/hold/order/return/payment
    API->>API: PreCheck block, gather context, detect rule hits
    API->>ADM: POST /api/internal/fraud-alerts + matched rules
    ADM->>ADM: Validate rules, apply hard rules, calculate Bot/Fraud scores
    ADM->>ADM: Choose level/action/scope, escalation, Shadow flag
    ADM->>DB: Save risk_decision; if level High/Critical upsert fraud_alert
    ADM-->>API: level/action/score/scopes/challenge/shadow
    API-->>FE: Allow, challenge, hold or block (unless Shadow/fail-open)
    UI->>ADM: GET /api/admin/fraud-alerts/summary and GET /api/admin/fraud-alerts
    UI->>ADM: GET /api/admin/fraud-alerts/{id}
    ADM->>DB: Read alert and linked decisions
    ADM-->>UI: Summary/list/details DTO
```

### Từng bước

1. Browser gắn Session ID, Device Fingerprint, webdriver/input flags; API bổ sung IP/user/order context.
2. Auth/Ticket/Payment detector chỉ tạo `RuleHit` cho các rule khớp. Hit gửi `Code`, `Level`, `Value`; điểm không được tin từ client, AdminAPI lấy cấu hình rule ở server.
3. AdminAPI bỏ rule không tồn tại, disabled hoặc sai type; trả chúng trong `IgnoredRules`.
4. AdminAPI tự bổ sung một số rule từ audit/decision history: FRD_L02 (block gần đây), FRD_A03 (đổi/reset password rồi booking), TRU_05 (decision từng được restore); resolve whitelist/blacklist.
5. RiskScoreCalculator tính Bot và Fraud riêng; Decide chọn verdict nghiêm trọng hơn.
6. Từ High trở lên, `UpsertAlertAsync` tạo hoặc gộp alert cùng type/user-or-session trong cửa sổ 15 phút. Mọi mức từ Medium trở lên vẫn có thể được lưu thành `risk_decision`; Low trả response sớm và không lưu decision/alert.
7. Nếu `SHADOW`, log/database vẫn nhận decision/alert nhưng downstream Guard cho phép request đi tiếp. `ENFORCE` mới áp dụng challenge/hold/block thật.
8. Admin xem dashboard; Staff xử lý trong Fraud Case queue theo assignment. Detail lấy alert và các decision, đồng thời che một phần session/device/IP.

## 4. Luật tính điểm

### 4.1 Tham số mặc định trong code (fallback)

Các giá trị dưới là fallback/default của `RiskConfig`, policy DB có thể override:

| Tham số | Mặc định | Ý nghĩa |
|---|---:|---|
| `CapGroup` | 40 | Điểm tối đa đóng góp của một group trong một loại score. |
| `CapTrust` | 30 | Mức điểm trust tối đa được trừ. |
| `BonusCombo` | 10 | Bonus khi đủ số group độc lập. |
| `ComboMinGroups` | 3 | Số group tối thiểu để cộng combo. |
| Medium / High / Critical | 30 / 60 / 80 | Ngưỡng chung, inclusive: score đúng ngưỡng đã vào level đó. |
| `CriticalMinGroups` | 2 | Critical cần signals thuộc ít nhất 2 group; thiếu group thì downgrade High. |
| `BotHighBlockHours` | 1 giờ | Block ngắn cho Bot High. |
| `BlockHoursLevel1/2` | 24 / 72 giờ | Block escalation lần 1/lần 2. |
| `EscalationWindowDays` | 30 ngày | Cửa sổ đếm các system non-shadow block trước đó. |
| `VipMinOrderAmount` | 20.000.000 | Ngưỡng đơn lớn mặc định; áp dụng nhánh fraud. |

Có thể cấu hình ngưỡng riêng `risk.threshold.bot.*` và `risk.threshold.fraud.*`; nếu không có thì fallback ngưỡng chung. Policy hợp lệ yêu cầu `0 < Medium < High < Critical <= 100`.

### 4.2 Tham số thật đang có trong PostgreSQL

Đã query PostgreSQL local `admin_db`, bảng `system_parameters`; `risk.rule_version = v1.159` và `risk.mode = SHADOW`. Các ngưỡng chung đang là Medium=30, High=60, Critical=80; riêng threshold Bot/Fraud không có giá trị override nên fallback về ngưỡng chung.

| Tham số DB | Giá trị hiện tại |
|---|---:|
| `risk.cap.group` | 40 |
| `risk.cap.trust` | 30 |
| `risk.bonus.combo` | 10 |
| `risk.combo.min_groups` | 3 |
| `risk.critical.min_groups` | 2 |
| `risk.threshold.medium/high/critical` | 30 / 60 / 80 |
| `risk.block.hours.level1/level2` | 24 / 72 |
| `risk.block.escalation_window_days` | 30 |
| `risk.trust.restore_days` | 30 |
| `risk.alert.sla_hours` | 2 |
| `risk.vip.min_order_amount` | 20,000,000 |
| `risk.ai.enabled`, `risk.ai.min_score` | true, 60 |
| `risk.appeal.deadline_days`, `risk.appeal.ticket_deadline_hours`, `risk.appeal.sla_hours` | 7 ngày, 24 giờ, 48 giờ |

### 4.3 Công thức

1. Loại rule có score `<= 0` khỏi danh sách risk.
2. **Dedup theo Code** (không phân biệt hoa thường): cùng mã chỉ giữ hit có `abs(score)` lớn nhất.
3. Gom risk rules theo `Group`, cộng điểm từng group rồi giới hạn: `groupScore = min(CapGroup, sum(rule scores))`.
4. `raw = sum(groupScore)`.
5. Nếu `groupCount >= ComboMinGroups`, cộng `BonusCombo` vào raw.
6. Tính trust riêng: nếu không bị disable, `trust = min(CapTrust, sum(abs(trust scores)))`; trust là điểm trừ, dấu âm/dương cấu hình đều lấy trị tuyệt đối.
7. Nếu hard rule block hoặc một risk rule có `DisableTrust`, trust bị vô hiệu hóa.
8. `score = clamp(raw - trust, 0, 100)`.

Bot và Fraud được tính riêng bằng cùng trust list. Do đó cùng trust modifier có thể được trừ khỏi cả Bot score lẫn Fraud score; đây không phải một lần trừ trên một tổng Bot+Fraud duy nhất.

**Ví dụ tính tay khớp dữ liệu thật (risk_decision_id=453):**

- H group: BOT_H01(30)+H02(20)+H03(10)+H04(15) = 75 → cap còn 40.
- E group: BOT_E01(30)+E03(20) = 50 → cap còn 40.
- Chỉ 2 group nên **không** cộng combo. Bot raw = 40+40 = 80.
- Fraud: FRD_T01(20) → T group 20.
- Trust rỗng. Score Bot = 80 (Critical), Fraud = 20 (Low). Bot thắng dominant → BLOCK SESSION+IP+DEVICE, lưu 2 dòng decision SESSION và IP.
- Kết quả DB đúng như trên: `score_by_group={"bot":{"E":40,"H":40},"fraud":{"T":20}}`, `bot_score=80`, `fraud_score=20`, `risk_level=Critical`, `reason_code=SCORE_CRITICAL`.

**Ví dụ combo (từ unit test, giả định điểm):** H=40 sau cap, V=35, E=15, 3 group → +10 → 100. Đây là cách combo hoạt động; dữ liệu thật hiện chưa có decision 3-group để đối chiếu.

**Ví dụ trust (minh họa):** raw 65, trust 15+20=35 nhưng cap 30 → 35, rơi xuống Medium. Trust thật trong DB hiện gần như không có hit TRU_* nên score chưa bị trừ nhiều.

### 4.4 Chọn type và level

- Bot score và Fraud score được tính độc lập.
- `botFirst = bot.Score >= fraud.Score`; nếu hai bên bằng điểm, Bot thắng tie-break dominant.
- Mỗi loại được phân level theo ngưỡng riêng của loại đó hoặc ngưỡng chung.
- Nếu level Critical nhưng `GroupCount < CriticalMinGroups`, hạ xuống High (`downgraded=true`).
- Sau đó chọn kết quả có `Severity = Action * 10 + Level` lớn hơn. Nếu severity bằng nhau, ưu tiên dominant theo phép so điểm ban đầu.

### 4.5 Điểm số không đồng nghĩa hành động giống nhau

| Loại | Level | Hành động mặc định | Challenge/scope |
|---|---|---|---|
| Cả hai | Low | ALLOW | Không challenge. |
| Bot | Medium | CHALLENGE | CAPTCHA. |
| Fraud | Medium | CHALLENGE | OTP. |
| Bot | High | BLOCK | SESSION + IP, mặc định 1 giờ. Riêng Critical bị downgrade vì chỉ có 1 group thì CHALLENGE CAPTCHA thay vì block. |
| Fraud | High | HOLD | Giao dịch chờ review; không phải block cứng. |
| Bot | Critical | BLOCK | SESSION + IP + DEVICE; cần đủ group độc lập. |
| Fraud | Critical | BLOCK | ACCOUNT; cần đủ group độc lập. |

**Ngoại lệ quan trọng:** Fraud cho khách VIP/đơn lớn, khi score đạt ngưỡng High trở lên, bị ép về **High + HOLD** (`HR_VIP`) kể cả score có thể ở Critical. Đây là quy tắc bảo vệ giao dịch lớn, không block tự động theo nhánh này.

Nếu hệ thống quyết định block nhưng request thiếu target cần thiết (ví dụ không có IP/session/device/user tương ứng scope), service đổi action thành HOLD với reason `_NO_TARGET`.

## 5. Hard rules và luật bổ trợ

Hard rules không phải điểm cộng thông thường, chúng có ưu tiên cao hơn scoring:

| Mã | Điều kiện/nguồn | Kết quả |
|---|---|---|
| `HR_WL` | User/device/IP nằm whitelist đang active. | Luôn Allow + Low, kể cả điểm risk cao. |
| `HR_BL01` | Card hash nằm blacklist. | Critical 100, Fraud, block ACCOUNT. |
| `HR_BL02` | Device fingerprint nằm blacklist. | Critical 100, Bot, block DEVICE. |
| `HR_BL03` | IP nằm blacklist. | Critical 100, Bot, block IP. |
| `HR_VIP` | Fraud + VIP hoặc amount >= `risk.vip.min_order_amount` + score >= High. | High + HOLD. |
| `FRD_L02` | User có block gần đây trong `WindowSec`. | AdminAPI tự thêm hit theo config nếu đã bật rule. |
| `FRD_A03` | Có password change/reset trong cửa sổ rule và request là booking có EventId. | AdminAPI tự thêm hit theo audit log. |
| `TRU_05` | Có decision được Staff/Admin restore trong cửa sổ cấu hình hoặc TrustRestoreDays. | Thêm trust modifier. |

Hard rule whitelist được kiểm tra trước blacklist theo thứ tự trong `ResolveHardRuleAsync`; nếu cùng request vừa match whitelist vừa blacklist, whitelist trả về trước. Hard blacklist được map theo card/device/IP. `InternalRiskCheckController` cũng kiểm tra active blacklist khi request kế tiếp tới API.

## 6. Bảng rule thật trong DB và đối chiếu với code

> Đọc trực tiếp từ `admin_db.system_parameters` (`category='risk_rule'`, rule_version **v1.159**). Cột "Code gửi" là mã detector thực sự gửi trong các file đã đọc. Có rule có cấu hình trong DB nhưng **chưa thấy detector gửi** — đánh dấu rõ ở cột cuối.

### 6.1 Bot rules

| Mã | Group | Điểm L1 / L2 | Window | Detector gửi mã này? | Điều kiện detector |
|---|---|---:|---:|---|---|
| BOT_H01 | H | 30 | — | Có (Auth/Ticket/Payment) | UA rỗng hoặc chứa curl, wget, python-requests, go-http-client, axios, okhttp, httpclient, postman… |
| BOT_H02 | H | 20 | — | Có | UA nói Chrome/Edge nhưng thiếu `sec-ch-ua` hoặc `sec-fetch-site`. |
| BOT_H03 | H | 10 | — | Có | Thiếu `Accept-Language` hoặc `Accept-Encoding`. |
| BOT_H04 | H | 15 | — | Có | Origin/Referer rỗng hoặc ngoài `Risk:AllowedOrigins`. |
| BOT_H05 | H | 25 | — | **Không** (comment trong code: bị `[Authorize]` chặn 401 trước) | Có cấu hình nhưng chưa gửi trong luồng hiện tại. |
| BOT_E01 | E | 30 | — | Có | `X-Webdriver=1` hoặc UA có headlesschrome, puppeteer, playwright, selenium, phantomjs. |
| BOT_E02 | E | 15 | — | **Không thấy gửi** (comment: cần ASN/GeoIP) — DB có 7 dòng decision chứa mã này, nhiều khả năng dữ liệu test/seed | Datacenter/VPN/Tor, chưa triển khai. |
| BOT_E03 | E | 20 | — | Có | Chỉ khi booking: `X-Had-Input=0`; vắng header → `signals_missing`. |
| BOT_S01 | S | 25 / 35 | 3600s (threshold 3 / 5) | **Không thấy gửi** | Cấu hình có 2 mức nhưng detector đọc code không sinh BOT_S01. |
| BOT_S02 | S | 20 | 3600s, threshold 5 | Có (AuthAPI register) | Đăng ký từ 1 IP đạt lần thứ 5 trong 1 giờ. |
| BOT_V01 | V | 25 / 35 | 10s (threshold 5 / 10) | Có | Request/session > 50 trong 10s là L1, > 100 là L2 (code dùng 50/100; DB threshold 5/10 là metadata, không phải ngưỡng code đọc). |
| BOT_V02 | V | 20 | — | Có (TicketAPI order) | Submit order dưới 3 giây kể từ hold. |
| BOT_V03 | V | 15 | — | **Không thấy gửi** | Cấu hình có nhưng không thấy detector sinh mã. |
| BOT_V04 | V | 25 | 60s, threshold 30 | Có | Booking > 30 lần/phút/IP. |
| BOT_B01 | B | 25 | — | Có (TicketAPI order) | Tạo order không có HoldId. |
| BOT_B02 | B | 15 | 600s, threshold 3 | **Không thấy gửi** | Cấu hình có nhưng không thấy detector sinh mã. |

### 6.2 Fraud rules

| Mã | Group | Điểm | Window | Detector gửi mã này? | Điều kiện |
|---|---|---:|---:|---|---|
| FRD_A01 | A | 20 | account_age_hours 24, tickets 4, amount 5,000,000 | Có (TicketAPI) | Account < 24h và mua ≥ 4 vé (ví dụ thật: "7 tickets for event 36"). |
| FRD_A02 | A | 15 | — | Có (AuthAPI register) | Email disposable/random-looking. |
| FRD_A03 | A | 30 | 1800s | Có (AdminAPI tự thêm) | Password changed/reset trong 30 phút rồi booking có EventId. |
| FRD_T01 | T | 20 | —, threshold 6 | Có | > 6 vé/event/account (ví dụ thật: 7 vé → hit). |
| FRD_T02 | T | 25 | 604800s (7 ngày), threshold 3 | Có | ≥ 3 return/refund trong 7 ngày. |
| FRD_T03 | T | 20 | 86400s, threshold 3 | Có (order) | ≥ 3 account cùng email/phone trong 24h. |
| FRD_L01 | L | 35, `disable_trust=true` | — | **Không thấy gửi** trong các detector đã đọc | Cấu hình chargeback/blacklist; rule này khi gửi sẽ vô hiệu hóa trust. |
| FRD_L02 | L | 20 | 7,776,000s (90 ngày) | Có (AdminAPI tự thêm) | Có block gần đây của user trong 90 ngày. |
| FRD_P01 | P | 25 | 600s, threshold 3 | Có (PaymentAPI) | ≥ 3 payment fail/10 phút. |
| FRD_P02 | P | 30 | 86400s, threshold 3 | **Không thấy gửi** | Cấu hình có, detector không sinh. |
| FRD_P03 | P | 15 | — | **Không thấy gửi** | Cấu hình có, detector không sinh. |
| FRD_P04 | P | 35 | 3600s, threshold 5 | **Không thấy gửi** | Cấu hình có, detector không sinh (đã có 1 dòng decision test). |
| FRD_M01 | M | 20 | 86400s, threshold 3 | **Không thấy gửi** | Cấu hình có, detector không sinh. |
| FRD_G01 | G | 15 | — | **Không thấy gửi** (cần GeoIP) | Cấu hình có, detector không sinh. |
| FRD_G02 | G | 30 | 900s | **Không thấy gửi** (cần GeoIP) | Cấu hình có, detector không sinh. |

### 6.3 Trust rules

| Mã | Group | Điểm | Window | Detector gửi mã này? | Điều kiện |
|---|---|---:|---:|---|---|
| TRU_01 | T | −15 | min_age_days 180, min_success_orders 3 | Có (TicketAPI) | Account **> 183 ngày** trong code (DB ghi 180 — lệch) và ≥ 3 đơn Paid. |
| TRU_02 | T | −10 | — | **Không thấy gửi** | Cấu hình có, detector không sinh. |
| TRU_03 | T | −10 | — | **Không thấy gửi** | Cấu hình có, detector không sinh. |
| TRU_04 | T | −10 | — | **Không thấy gửi** | Cấu hình có, detector không sinh. |
| TRU_05 | T | −20 | 2,592,000s (30 ngày) | Có (AdminAPI tự thêm) | Decision từng được Staff/Admin restore. |

**Tổng kết thực tế:** DB có **36 rule** (16 Bot + 15 Fraud + 5 Trust) và 23 tham số `risk_config` (tổng 59 dòng). Detector source hiện chỉ gửi **21 mã** (11 Bot: H01–H04, E01, E03, V01, V02, V04, S02, B01; 8 Fraud: A01, A02, A03, L02, P01, T01–T03; 2 Trust: TRU_01, TRU_05), trong đó A03/L02/TRU_05 do AdminAPI tự thêm chứ không phải detector ở service nguồn. 15 mã còn lại là cấu hình sẵn cho tương lai hoặc do con người nhập policy. Cần phân biệt "rule có cấu hình" và "rule đang được dùng" khi trình bày.

**Hai chỗ lệch giữa DB và code cần biết:**

- **BOT_V01:** DB ghi `threshold=5, threshold_l2=10`, nhưng `BotRuleDetector` hardcode ngưỡng **50 và 100 request/10 giây**. DB threshold của rule này chỉ là metadata, không được code đọc; muốn đổi ngưỡng velocity phải sửa code + build lại.
- **TRU_01:** DB ghi `min_age_days=180`, nhưng `TicketRiskService` hardcode **183 ngày** (`TimeSpan.FromDays(183)`). Tài khoản 180–182 ngày tuổi sẽ không được cộng trust dù policy đọc ra 180.

### 6.4 Dữ liệu thật trên môi trường dev (02/12/2026)

- `fraud_alerts`: **33** bản ghi. Theo level: 22 Critical, 8 High, 2 Medium, 1 Low. Theo type: 26 Bot, 7 Fraud. Breakdown giao nhau: Critical = 21 Bot + 1 Fraud; High = 4 Bot + 4 Fraud; Medium = 1 Bot + 1 Fraud; Low = 1 Fraud. Có 3 alert dưới High (2 Medium, 1 Low), không phù hợp với luồng `UpsertAlertAsync` hiện tại vốn chỉ tạo/gộp alert từ High trở lên; đây là dữ liệu cũ/seed hoặc được tạo bởi luồng khác, chưa thể kết luận nguyên nhân chỉ từ snapshot DB.
- `risk_decision`: **454** bản ghi, trong đó **414 shadow / 40 non-shadow** — phần lớn do `risk.mode=SHADOW`. Nhóm shadow: BLOCK/IP Active 241, CHALLENGE Active 101, HOLD Active 66, BLOCK/DEVICE Active 3, BLOCK/SESSION Active 3. Nhóm non-shadow chỉ 40 dòng: CHALLENGE 21, BLOCK/ACCOUNT Restored 8, BLOCK/ACCOUNT Expired 3, BLOCK/TICKET Overturned 3, BLOCK/ACCOUNT Overturned 2, BLOCK/TICKET Active 2, HOLD/SESSION Restored 1.
- Top rule từng xuất hiện trong decision: BOT_H03 (340 lần), BOT_H04 (339), BOT_H01 (338), FRD_T01 (302), BOT_B01 (299), BOT_V04 (238), BOT_V01 (218).
**Reason code trong DB snapshot:** `SCORE_CRITICAL` 241, `SCORE_MEDIUM` 121, `SCORE_HIGH` 65, `MANUAL_BLOCK` 13. Ngoài các reason code engine hiện tại tạo ra, snapshot còn có `BOT_VELOCITY`, `GEO_MISMATCH`, `VELOCITY_ANOMALY`, `PAYMENT_ANOMALY` và 10 dòng reason code rỗng. Các giá trị cũ/ngoại lai này không khớp với reason code mà `RiskScoreCalculator` hiện tại phát ra; không nên xem chúng là rule đang chạy nếu chưa xác định nguồn ghi.

- `risk_decision` level: Critical 251, Medium 124, High 79 (không có Low — đúng thiết kế, Low không lưu decision).
- `risk_appeal`: 5 Accepted, 3 Pending.
- `fraud_alerts.ai_summary`: 30/33 alert đã có summary.

Ví dụ một record thật (`risk_decision_id=453`, alert 33, user 49): Bot 80 / Fraud 20, Critical → BLOCK SESSION. `score_by_group = {"bot":{"E":40,"H":40},"fraud":{"T":20}}`, triggered rules: BOT_H01(30)+H02(20)+H03(10)+H04(15) → H group 75 cap 40; E01(30)+E03(20) → E group 50 cap 40; tổng 80, không combo vì chỉ 2 group. Fraud T=20. Tính tay khớp chính xác với DB — minh chứng công thức cap group hoạt động đúng.

## 7. Từ score đến alert/decision được lưu như thế nào?

### Alert

- Tạo alert khi `decision.Level >= High` (tức High/Critical), không phải mọi Medium challenge đều thành alert.
- `AlertType` là dominant `Bot` hoặc `Fraud`.
- Nếu có alert cùng type, user (hoặc khi thiếu user thì session) tạo trong 15 phút và còn `Open`, alert có thể được cập nhật thay vì tạo mới.
- Alert detail giữ `risk_score`, `bot_score`, `fraud_score`, `risk_level`, status, user/order/ticket/event/session, details và AI summary.
- Summary `Total` là số alert trong khoảng thời gian; không phải số decision.

### Risk decision

Decision được lưu khi level Medium trở lên (trừ Low/whitelist trả sớm). Lưu rule version, score by group, triggered rules, trust modifiers, signals missing, hard rule, reason code, action, scope, status, Shadow, expiry và actor.

Một quyết định block nhiều scope có thể sinh nhiều decision rows. Scope thật bị giới hạn theo target có trong event; nếu không có target nào dùng được, chuyển HOLD để tránh block rỗng.

### Escalation

Đếm system-generated, non-shadow BLOCK trước đó trong `EscalationWindowDays` (mặc định 30 ngày), khớp user hoặc device; khi không có user thì so IP:

1. Lần đầu: block `BlockHoursLevel1` mặc định 24h.
2. Lần thứ hai: block `BlockHoursLevel2` mặc định 72h.
3. Từ lần thứ ba: HOLD, `RequiresManualReview=true`, reason `ESCALATION_MANUAL_REVIEW` thay vì tiếp tục block.

Bot High có nhánh block ngắn riêng (`BotHighBlockHours`, mặc định 1h). Block hard-rule cũng chạy escalation; lần thứ ba chuyển Hold/manual review.

## 8. Dashboard và Details: API/backend/frontend

### API chính

| Verb và route | Quyền | Tác dụng |
|---|---|---|
| `GET /api/admin/fraud-alerts/summary?from=&to=` | Admin | Summary, mặc định 7 ngày gần nhất. |
| `GET /api/admin/fraud-alerts?...` | Admin | Filter/paging alert. `PageSize` server kẹp 1..100. |
| `GET /api/admin/fraud-alerts/{id}` | Admin hoặc Staff được giao | Alert và decisions. Session/device/IP được mask một phần. |
| `POST /api/admin/fraud-alerts/{id}/ai-summary` | Admin | Tạo/regenerate AI summary. |
| `GET /api/admin/fraud-cases` | Admin/Staff | Queue case; Staff filter bị ép về assignment của họ. |
| `POST /api/admin/fraud-cases/{id}/assign` | Admin | Giao case cho active Staff, chuyển InReview. |
| `POST /api/admin/fraud-cases/{id}/recommend` | Admin/Staff được giao | Staff ghi đề xuất; không phải quyết định cuối. |
| `POST /api/admin/fraud-cases/{id}/resolve` | Admin | Outcome Confirmed/FalsePositive/Dismissed. |
| `GET/POST /api/admin/risk/blocks` | Risk-review policy; UI chỉ Admin | Liệt kê/tạo block thủ công. |
| `POST /api/admin/risk/blocks/{id}/restore` | Risk-review policy; UI chỉ Admin | Restore block active. |
| `GET/PUT /api/admin/risk/policy` | Policy `CanReviewFraud` | Đọc/cập nhật rule/config; thay đổi có audit và tự tăng `rule_version`. |
| `POST /api/internal/fraud-alerts` | Service-to-service API key | Nhận ingest từ Auth/Ticket/Payment. |
| `GET /api/internal/risk/check` | Service-to-service API key | Check active block/blacklist trước request. |

### Dashboard query

`FraudAlertService.GetSummaryAsync` lấy cấu hình SLA; `from/to` đổi UTC, mặc định `to=now`, `from=to-7d`, `from > to` trả 400. Repository group-by level/type/status, đếm Open+InReview High/Critical và subset quá SLA. Search lọc trực tiếp theo level/type/status/user/date rồi phân trang mới nhất trước.

Frontend dashboard gọi summary và search song song. Trường `To` là ngày `YYYY-MM-DD`; `riskApi.js` biến thành cuối ngày để không bỏ sót phần còn lại của ngày được chọn.

### Detail response và dữ liệu điều tra

`GetDetailAsync`:

1. Đọc alert theo ID; không có thì 404.
2. Lấy các `risk_decision` gắn `FraudAlertId`, xếp theo thời gian tạo.
3. Map thành DTO; parse JSON fields để frontend hiển thị có cấu trúc.
4. Mask session/device thành tối đa 8 ký tự đầu + ellipsis; mask IP một phần.
5. Controller kiểm tra Staff: `AssignedTo == currentUserId`, nếu không 403.

Frontend detail có:

- Alert info và linked Order/Ticket/Event IDs.
- AI analysis: verdict/confidence/summary/key signals/suggested action/caveats; màn hình nói rõ final decision thuộc Admin.
- Decisions: action, scope, status, reason code, shadow, expiry, actor, score by group, triggered rules.
- Block: Admin-only UI, scope ACCOUNT/TICKET/IP, 1..720 giờ, reason 10..500 ký tự. Server kiểm tra owner/target, trạng thái vé, whitelist, duplicate, giới hạn scope active và không cho block Admin/Staff account hoặc chính mình.
- Restore: Admin-only UI, chỉ decision BLOCK/HOLD active, non-shadow; reason 10..500 ký tự. Ticket block phải được TicketAPI unblock thành công trước khi cập nhật.

### Case review và vai trò

- `AssignAsync`: chỉ case Open/InReview mới assign; assignee phải active Staff; set status InReview và xóa recommendation cũ của reviewer trước.
- Staff chỉ recommend khi case đang InReview và được giao cho chính Staff đó.
- Resolve chỉ Admin; note 10..500 ký tự. FalsePositive/Dismissed không được đóng khi còn restriction active; phải restore trước. Pending appeal cũng chặn resolve đến khi xử lý appeal.
- Các thao tác assign/recommend/resolve/block/restore/policy có audit log ở controller/service tương ứng.

## 9. Shadow, enforcement và các trạng thái

### `risk.mode`

- `SHADOW`: engine vẫn tính toán và ghi dữ liệu, nhưng Auth/Ticket/Payment RiskGuard trả Allow; customer không bị block/challenge bởi verdict vừa tính.
- `ENFORCE`: áp dụng verdict thật. Chuyển mode cần Admin, reason 10..500 ký tự và audit; rule/config có thể được cache tối đa 60 giây.
- `Risk:Enabled=false` ở các service nguồn bỏ qua risk guard.
- RiskClient có timeout 2 giây và **fail-open** khi ingest/check lỗi hoặc AdminAPI không phản hồi: request nguồn được cho qua. Đây là lựa chọn availability, không phải bảo đảm chống gian lận khi AdminAPI lỗi.

### Action và HTTP response ở service nguồn

- ALLOW: tiếp tục.
- CHALLENGE: `428 RISK_CHALLENGE`, challengeType CAPTCHA hoặc OTP. Frontend mở modal, nhận token và phát lại request một lần.
- HOLD: `403 RISK_HOLD`, giao dịch chờ review.
- BLOCK: `403 RISK_BLOCKED`.
- Nếu challenge đã được xác minh bởi challenge verifier thì Guard cho phép request tiếp tục.

### Status khái quát

Alert thường bắt đầu `Open`; assign thì `InReview`; review có thể `Resolved`, `FalsePositive`, `Dismissed`. Decision block bắt đầu `Active`, có thể `Restored`, `Overturned`, `Expired`. `SHADOW` decision không có hiệu lực enforcement và không thể restore như block thật.

Maintenance worker chạy chu kỳ 30 giây: block hết hạn chuyển `Expired`, ticket scope gọi TicketAPI để mở lại; notification pending được gửi có idempotency key.

## 10. Các thuật ngữ trên màn hình

| Tên | Giải thích |
|---|---|
| Risk score | Score đã tính sau group cap, combo, trust, clamp. |
| Bot score / Fraud score | Hai score riêng, phục vụ phân loại nguồn rủi ro. |
| Dominant | Loại có score cao hơn; nếu bằng nhau Bot thắng tie-break. |
| Risk level | Low/Medium/High/Critical theo ngưỡng; level không tự nói hết action. |
| Action | Allow, Challenge, Hold hoặc Block. |
| Scope | Đối tượng áp dụng: ACCOUNT, TICKET, IP, SESSION, DEVICE. |
| Hard rule | Whitelist/blacklist đặc biệt, ưu tiên hơn scoring. |
| Score by group | Điểm đã cộng và cap theo group cho Bot/Fraud. |
| Triggered rules | Mã rule, loại, group, điểm cấu hình và evidence value. |
| Trust modifiers | Tín hiệu tin cậy được trừ, sau khi cap. |
| Signals missing | Tín hiệu không lấy được; không đồng nghĩa rule hit. |
| Escalation | Cấp lặp lại block trong cửa sổ cấu hình. |
| Shadow | Decision chỉ ghi log, không thi hành. |
| SLA overdue | High/Critical còn Open/InReview lâu hơn số giờ SLA tính từ CreatedAt. |

## 11. Những điểm cần đọc cẩn thận khi demo/bảo trì

1. **Điểm thật nằm trong DB, không trong code.** Đã đọc `admin_db.system_parameters` (rule_version v1.159). Nếu môi trường khác, gọi `GET /api/admin/risk/policy?category=risk_rule` hoặc query SQL ở §12 để lấy điểm hiện hành. Không suy điểm từ tên rule.
2. **Nhiều rule có cấu hình nhưng chưa có detector gửi.** BOT_S01, BOT_B02, BOT_V03, BOT_H05, FRD_P02/P03/P04, FRD_M01, FRD_G01/G02, TRU_02/03/04, FRD_L01 có trong DB nhưng grep source không thấy nơi sinh `RuleHit`. Khi demo đừng nói các rule này đang hoạt động.
3. **Medium không đồng nghĩa có alert trên dashboard.** Medium tạo challenge/decision nhưng `FraudAlert` chỉ upsert từ High trở lên.
4. **High Bot khác High Fraud.** Bot High block session+IP ngắn; Fraud High hold để review.
5. **Critical cần nhiều group.** Một group không đủ `CriticalMinGroups` thì downgrade High, với Bot High đơn group còn đổi sang CAPTCHA; Fraud thành Hold.
6. **Tên Dashboard đang rộng hơn dữ liệu:** UI ghi “Fraud alert dashboard” và gom cả Bot/Fraud; alert type quyết định bởi dominant score.
7. **SLA có hai chỗ thể hiện mặc định:** Backend lấy `risk.alert.sla_hours`, frontend `FraudAlertDashboardPage.jsx` đang hardcode 2h. Nếu policy thay đổi backend nhưng không sửa frontend, badge Overdue trong list có thể lệch Summary.
8. **Bot counter là in-memory, single instance.** Restart/multi-instance có thể làm velocity count khác nhau; đây không phải distributed counter.
9. **Detector có thể khác giữa các API.** Cần đối chiếu bản Auth/Ticket/Payment cụ thể khi thêm rule hoặc khi demo; không giả định detector giống hệt nhau.
10. **AI không tính điểm và không thi hành block.** Rule system quyết định score/action; AI chỉ giải thích và gợi ý.
11. **Staff không dùng Dashboard endpoint summary/list.** Các API đó Admin-only; Staff thao tác qua Fraud Case queue và chỉ xem assigned case detail.
12. **Dữ liệu PII được che một phần, không hoàn toàn ẩn.** Không copy IP/session/device ra ngoài môi trường xử lý được phép.
13. **Kiểm thử ENFORCE cần cẩn trọng.** Ghi lại policy/mode gốc; dùng môi trường test, restore block, khôi phục cấu hình sau test. Không thử chặn người dùng thật.

## 12. Cách tra điểm rule hiện hành

Tôi đã truy vấn PostgreSQL local trên `localhost:5432`, database `admin_db`, bảng `system_parameters`. Kết quả là policy version `v1.159` và bảng rule chi tiết được ghi ở §6. Đây là trạng thái DB tại thời điểm kiểm tra; nếu policy đã đổi sau đó, lấy lại bằng API hoặc SQL.

Từ Admin có quyền risk policy:

```http
GET /api/admin/risk/policy?category=risk_rule
Authorization: Bearer <ADMIN_TOKEN>
```

Hoặc SQL chỉ đọc:

```sql
SELECT param_key, param_value
FROM system_parameters
WHERE category = 'risk_rule'
ORDER BY param_key;
```

Khi cập nhật policy qua UI/API:

- Cần reason 10..500 ký tự, không nhận duplicate key/no-op.
- Validate mode, ngưỡng, cap, escalation và rule fields.
- Mỗi lần cập nhật tăng `risk.rule_version` nếu không sửa version thủ công.
- Ghi audit log; provider cache cấu hình 60 giây rồi mới hết hạn (update service có invalidate cache cục bộ).

## 13. Tóm tắt nhanh

- **Medium:** mặc định score từ 30 đến 59; Bot → CAPTCHA, Fraud → OTP. Không tự sinh Fraud Alert theo code hiện tại.
- **High:** mặc định 60 đến 79; Bot → block SESSION+IP khoảng 1h, Fraud → HOLD; VIP/đơn lớn Fraud cũng ép High/HOLD. Nếu bị downgrade từ Critical một group, Bot yêu cầu CAPTCHA.
- **Critical:** mặc định 80 đến 100 và cần tối thiểu 2 group; Bot → block SESSION+IP+DEVICE, Fraud → block ACCOUNT. Hard blacklist có thể Critical/100 trực tiếp. Block escalation lần thứ 3 chuyển HOLD/manual review.
- Điểm rule cụ thể lấy từ DB policy (đã liệt kê thật ở §6), không thể kết luận chỉ từ code default.
- Dashboard/Details là bề mặt quản trị của alert và decisions; quyền Staff bị giới hạn theo case assignment.
