CONCERTSHIELD - POSTGRESQL UPGRADE FOR THE CURRENT WORKING TREE
============================================================

Đã fetch origin/develop từ GitHub: tanma134/ConcertShieldSystem.
Mốc đối chiếu: 55e57b5, 2026-11-29 15:18:13 +0700 (feat : Fix block ticket).
Đích: code working tree hiện tại, gồm cả thay đổi chưa commit.
Không đổi nhánh, không commit/push và chưa áp dụng patch vào database thật.

1. CÁCH CHẠY
------------
Trong pgAdmin / DBeaver: mở đúng database rồi chạy riêng từng file:

  event_db   -> 01_event_db.sql   -> verify_event_db.sql
  ticket_db  -> 02_ticket_db.sql  -> verify_ticket_db.sql
  payment_db -> 03_payment_db.sql -> verify_payment_db.sql

CheckinAPI hiện cấu hình DefaultConnection đến ticket_db. Không chạy phần check-in
vào database checkin_db chỉ vì tên service là CheckinAPI.
Nếu appsettings/environment của máy khác dùng tên DB khác, chọn DB theo cấu hình đó.

Với psql, có thể dùng một lệnh (sửa username/host/port theo máy):

  psql -h localhost -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -f database/upgrade_current_from_develop/run_all_psql.sql

run_all_psql.sql dùng \connect và \ir: chỉ dùng trong psql, không dán vào pgAdmin.
Ba file 01/02/03 không có lệnh chuyển database nên dùng được với Query Tool.
Mỗi DB có transaction riêng; không có transaction nguyên tử xuyên ba DB.
Nếu một file lỗi: ROLLBACK phiên lỗi trước khi sửa nguyên nhân và chạy lại.

2. PHẦN THỰC SỰ MỚI SO VỚI CODE DEVELOP
--------------------------------------
event_db:
  Bảng ticket_inventory_releases:
    release_key varchar(100) PRIMARY KEY
    event_id integer NOT NULL
    ticket_type_id integer NOT NULL
    quantity integer NOT NULL CHECK > 0
  Vai trò: chống nhả tồn kho nhiều lần khi retry cùng thao tác hoàn vé.

ticket_db:
  orders.refund_policy_json jsonb
  orders.refund_state varchar(30) NOT NULL DEFAULT 'None'
  ticket_return_requests.proof_url text
  ticket_return_requests.execution_mode varchar(30) NOT NULL DEFAULT 'Manual'
  ticket_return_requests.payout_claimed_by integer
  ticket_return_requests.payout_claimed_at timestamptz
  Vai trò: giữ policy lúc mua, trạng thái hoàn, evidence, mode và người claim payout
  qua nhiều request/restart. Default cho bản ghi cũ không tái tạo được lịch sử đã mất.

payment_db:
  payment_refunds.operation_key varchar(100)
  uq_payment_refunds_operation_key UNIQUE(operation_key)
  Vai trò: tách khóa thao tác chống lặp khỏi reference kết quả ngân hàng.

Kết luận riêng phần thay đổi nhánh: 1 bảng mới + 7 cột mới trên bảng đã có + 1 unique index.

3. THIẾU SẴN TRONG SCRIPT NỀN CỦA DEVELOP
---------------------------------------
Đây là cấu trúc mà code đã dùng nhưng database/*_db.sql chưa tạo đủ. Không gọi tất cả
những thứ này là feature mới của nhánh hiện tại.

event_db:
  event_staff: shift_date, shift_end_date, shift_start_time, shift_end_time,
               can_checkin, can_manage_incidents, can_manage_support_cases.
  seats: held_by_user_id, hold_expires_at.
  ShiftStartTime/ShiftEndTime được EF map là varchar(50), không phải PostgreSQL time.

ticket_db (5 bảng):
  ticket_reconciliations: lịch sử đợt quản trị/đối soát vé.
  ticket_revocations: lịch sử thu hồi vé; liên kết reconciliation_id.
  ticket_reissues: lịch sử cấp lại vé.
  checkin_logs: lịch sử quét/check-in theo CheckinDbContext.
  offline_sync_conflicts: conflict_id dạng chuỗi, dữ liệu hai lần scan và resolution.

Constraints tương thích:
  applied_event_changes.type cần chấp nhận Cancel ngoài Postpone/Reschedule.
  event_change_requests type/date cần chấp nhận Cancel và không có lịch mới.
  ticket_return_requests.status cần đủ các trạng thái xử lý hoàn hiện tại.

Các cột bảo vệ DB cũ cũng được ADD IF NOT EXISTS: bank_verification_json jsonb,
evidence_url, manual refund fields, last_exit_at/checked_in_gate/is_inside/re_entry_count.
Chúng đã xuất hiện ở mapping hoặc SQL develop nên không tính là phần mới của nhánh.

4. ĐỐI CHIẾU DATABASE CỤC BỘ ĐANG CẤU HÌNH
----------------------------------------
Đã đọc metadata bằng truy vấn read-only trước khi tạo patch. Tại thời điểm kiểm tra:
  event_db: thiếu event_staff.shift_end_date.
  ticket_db: thiếu checkin_logs và offline_sync_conflicts.
  Các field refund mới, bank_verification_json và operation_key đã có trong DB cục bộ.
  ticket_inventory_releases cũng đã có.
  payment_db không thiếu cột được PaymentDbContext yêu cầu.
Vì vậy không đồng nhất 'thiếu trong script develop' với 'thiếu trong DB của máy này'.
Máy khác có thể có kết quả khác; dùng verify_*.sql sau cập nhật.

5. KHÔNG SAO CHÉP MỌI BẢNG THỪA TỪ DB CỤC BỘ
--------------------------------------------
Live event_db có các bảng ticket/order cũ; không có nghĩa EventAPI hiện cần tạo chúng.
Một số bảng refund/audit/job cũ trong live DB cũng không còn là mapping được dùng.
Bộ patch lấy yêu cầu từ model hiện tại và SQL thực tế, không đồng bộ mù toàn bộ live DB.
xmin là cột hệ thống PostgreSQL phục vụ concurrency; không tạo bằng ALTER ADD COLUMN.
IsConcurrencyToken() trên status không cần thêm cột riêng.

EventDbContext còn mapping reviews và EventRepository.HardDeleteAsync còn Include Reviews,
nhưng review đã chuyển sang ReviewAPI và event_db.sql chủ động bỏ bảng cũ. HardDeleteAsync
không có caller được tìm thấy trong EventAPI hiện tại. Không tự tạo một nguồn review thứ hai
để che lệch kiến trúc. verify_event_db.sql loại mapping legacy này; nếu kích hoạt hard delete
thì phải sửa đường gọi/model trước. Đây là hạn chế code, không phải cột mới cần ADD.

6. HÀNH VI AN TOÀN VÀ GIỚI HẠN
-----------------------------
Không DROP TABLE, TRUNCATE, DELETE dữ liệu hay reset identity. Không seed tài khoản/vé.
Không dùng database/event_db.sql để nâng cấp DB có dữ liệu: file đó có phần reseed/xóa dữ liệu.
Các patch có IF NOT EXISTS, transaction, lock timeout và statement timeout.
DROP CONSTRAINT trong patch là thay ràng buộc cũ bằng tập giá trị tương thích code,
không phải xóa hàng. Dữ liệu vi phạm ràng buộc mới khiến transaction thất bại.
operation_key trùng khiến patch dừng; không tự xóa/gộp giao dịch.
bank_verification_json dạng text/varchar/json sẽ chuyển sang jsonb bằng giá trị JSON hợp lệ.
Text rỗng thành SQL NULL; JSON sai khiến rollback, không tự xóa evidence.
Không thay đổi field này thành text vì EF đang map jsonb.

Nếu đã chạy script cũ tạo offline_sync_conflicts với conflict_id integer, ticket_id/device_id,
patch sẽ dừng có thông báo để tránh hủy dữ liệu. Layout đó khác model hiện tại dùng CONF-...;
cần migration dữ liệu riêng, không giải quyết bằng CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS không sửa cấu trúc một bảng đã tồn tại nhưng khác schema.
verify_*.sql phát hiện thiếu cột; chúng không bảo đảm mọi custom constraint/default/trigger
trên DB khác đều tương thích. Không tự điền thông tin lịch sử tài chính không tồn tại.

7. KIỂM CHỨNG
-------------
validation.json: dựng database tạm từ đúng ba SQL nền ở commit develop nêu trên,
chạy patch hai lần, kiểm toàn bộ bảng/cột EF được chọn và so count/hash dữ liệu cũ.
validation_live_schema.json: copy schema-only từ DB cấu hình vào database tạm rồi chạy
patch hai lần và verify mapping. Không copy/chỉnh dữ liệu ứng dụng thật.
Có 502 cặp bảng/cột được kiểm trong 4 DbContext: Event, Ticket, Payment và Checkin.
Event reviews legacy bị loại theo giải thích ở mục 5. Bảng release idempotency tạo bằng
SQL thô được kiểm thêm qua script tạo bảng và kết quả metadata.
Không tuyên bố đã test UI, ngân hàng hoặc mọi nghiệp vụ chỉ từ kiểm chứng schema.
Phần Auth/Admin/Incident không có thay đổi model/schema trong diff hiện tại so với develop;
bộ patch này không thay thế bộ khởi tạo các service đó trên một máy chưa cài hệ thống.
